alter table public.products add column bundle_contents text,
 add constraint products_bundle_contents_check check(bundle_contents is null or (
 cardinality(string_to_array(bundle_contents,E'\n')) between 2 and 30 and
 bundle_contents ~ E'^[^\n]{2,120}(\n[^\n]{2,120})+$' and bundle_contents !~ E'(^|\n)[[:blank:]]*(\n|$)'));
CREATE OR REPLACE FUNCTION public.colego_match_fit(w wanted_posts, p products)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(p.status='available' and p.moderation_status='approved' and w.user_id<>p.user_id
    and w.status='active' and not w.match_paused and not public.are_users_blocked(w.user_id,p.user_id)
    and (w.max_price is null or p.price<=w.max_price)
    and (nullif(w.category,'') is null or w.category in ('Otro','Otros') or w.category=p.category)
    and (w.match_size is null or lower(trim(p.size))=lower(trim(w.match_size)))
    and (w.match_edition is null or lower(trim(p.book_edition))=lower(trim(w.match_edition)))
    and case when w.match_isbn is not null then w.match_isbn=p.isbn else
      numnode(plainto_tsquery('pg_catalog.spanish',w.query))>0 and
      (public.colego_match_words(p.title) @@
      public.colego_match_query(w.query,' & ') or exists(select 1 from regexp_split_to_table(p.bundle_contents,E'\n') item where public.colego_match_words(item) @@ public.colego_match_query(w.query,' & '))) end
    and (w.scope='country' or
      (w.scope in ('zone','both') and nullif(w.zone_code,'')=p.zone_code
        and exists(select from public.profiles buyer where buyer.id=w.user_id and buyer.zone_code=w.zone_code)
        and exists(select from public.profiles seller where seller.id=p.user_id and seller.zone_code=p.zone_code))
      or (w.scope in ('school','both') and w.school_code=p.school_code
        and public.colego_verified_school(w.user_id,w.school_code)
        and public.colego_verified_school(p.user_id,p.school_code))),false)
$function$
;
CREATE OR REPLACE FUNCTION public.colego_match_results(p_wanted uuid)
 RETURNS TABLE(id uuid, title text, price integer, condition text, exact_isbn boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id,case when p.bundle_contents is null then p.title else p.title||' · Incluido en un lote de '||cardinality(string_to_array(p.bundle_contents,E'\n'))||case when p.category='Libros' then ' libros' else ' materiales' end||' · Precio total' end,p.price,p.condition,w.match_isbn is not null
  from public.wanted_posts w join public.products p on p.status='available' and p.moderation_status='approved'
    and (p.bundle_contents is not null or p.isbn=w.match_isbn or (w.match_isbn is null and public.colego_match_words(p.title) @@
      public.colego_match_query(w.query,' & ')))
  where w.id=p_wanted and w.user_id=auth.uid() and public.colego_match_fit(w,p)
  order by (w.min_price is null or p.price>=w.min_price) desc,
    (p.school_code=w.school_code) desc nulls last, p.price, p.id limit 24
$function$
;
CREATE OR REPLACE FUNCTION public.notify_wanted_product_matches()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w public.wanted_posts%rowtype;
begin
  if new.status is distinct from 'available' or new.moderation_status is distinct from 'approved' then return new; end if;
  for w in select candidate.* from public.wanted_posts candidate
    where candidate.status='active' and not candidate.match_paused and candidate.match_frequency<>'off'
      and (new.bundle_contents is not null or candidate.match_isbn=new.isbn or (candidate.match_isbn is null
        and public.colego_match_words(candidate.query) @@ public.colego_match_query(new.title,' | ')))
      and public.colego_match_fit(candidate,new)
    order by candidate.user_id,candidate.created_at
  loop
    perform pg_advisory_xact_lock(hashtext('colego-match'),hashtext(w.user_id::text));
    if not exists(select from public.colego_match_push sent where sent.user_id=w.user_id
      and sent.created_at>now()-case w.match_frequency when 'daily' then interval '1 day' else interval '1 hour' end)
      and not exists(select from public.notifications n where n.user_id=w.user_id and n.product_id=new.id and n.type='wanted_match')
    then
      insert into public.colego_match_push(user_id,product_id) values(w.user_id,new.id) on conflict do nothing;
      if found then
        insert into public.notifications(user_id,actor_id,type,title,body,product_id,action_url,metadata)
        values(w.user_id,new.user_id,'wanted_match','¡Encontramos lo que buscabas!',
          new.title||case when new.bundle_contents is null then '' else ' · Lote completo' end||' por $'||new.price||case w.scope when 'school' then ' en tu colegio.' when 'zone' then ' en tu zona.' else '.' end,
          new.id,'/producto?id='||new.id,jsonb_build_object('wanted_post_id',w.id,'scope',w.scope));
      end if;
    end if;
  end loop;
  return new;
end;
$function$
;