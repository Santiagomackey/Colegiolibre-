alter table public.school_course_materials add column isbn text not null default ''
  check(isbn='' or isbn ~ '^([0-9]{9}[0-9X]|[0-9]{13})$');
grant update(isbn) on public.school_course_materials to service_role;
alter table public.products add column confirmed_course_materials uuid[];
create function public.course_book_title(value text) returns text language sql immutable strict set search_path='' as $$
  select trim(regexp_replace(translate(lower(value),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))
$$;
create or replace function public.school_material_list(p_school uuid,p_user uuid,p_codes text[])
returns table(id uuid,course text,title text,edition text,owned boolean,watching boolean,products jsonb)
language sql stable set search_path='' as $$
 select m.id,m.course,m.title,m.edition,
 exists(select from public.school_material_owned o where o.material_id=m.id and o.user_id=p_user),
 exists(select from public.wanted_posts w where w.course_material_id=m.id and w.user_id=p_user and w.status='active'),
 coalesce((select jsonb_agg(to_jsonb(matches)) from (
 select p.id,p.title,p.price from public.products p where p.school_code=any(p_codes)
 and p.status='available' and (p.moderation_status='approved' or p.moderation_status is null)
 and p.user_id is distinct from p_user
 and (
   (p.category='Libros' and m.isbn<>'' and m.isbn=upper(regexp_replace(coalesce(p.isbn,''),'[[:space:]-]','','g')))
   or (p.category='Libros' and m.id=any(p.confirmed_course_materials)
       and public.course_book_title(m.title)<>'' and strpos(' '||public.course_book_title(p.title)||' ',' '||public.course_book_title(m.title)||' ')>0)
   or ((p.category is distinct from 'Libros' or (p.confirmed_course_materials is null and m.isbn='')) and strpos(lower(p.title),lower(m.title))>0
 and (m.edition='' or strpos(lower(concat_ws(' ',p.book_edition,p.title)),lower(m.edition))>0))
 )
 order by p.created_at desc,p.id limit 10) matches),'[]'::jsonb)
 from public.school_course_materials m where m.school_id=p_school order by m.course,m.title,m.id
$$;

create or replace function public.publish_wanted_listing(p_chat uuid,p_id uuid,p_listing jsonb)
returns table(id uuid) language plpgsql security invoker set search_path='' as $$
declare item public.products%rowtype;
begin
  if not exists(select from public.listing_request_details(p_chat)) then raise exception 'El pedido no está disponible.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  if exists(select from public.wanted_listing_delivery d where d.product_id=p_id and d.chat_id=p_chat and d.seller_id=auth.uid()) then
    return query select p_id; return;
  end if;
  item:=jsonb_populate_record(null::public.products,p_listing);
  insert into public.products(id,user_id,title,category,condition,price,description,bundle_contents,book_edition,isbn,
    image_url,image_urls,location,custom_location,school_level,school_year,subject,subcategory,size,confirmed_course_materials,
    school,school_code,school_name,seller_name,zone,zone_code,country,status,moderation_status)
  values(p_id,auth.uid(),item.title,item.category,item.condition,item.price,item.description,item.bundle_contents,item.book_edition,item.isbn,
    item.image_url,item.image_urls,item.location,item.custom_location,item.school_level,item.school_year,item.subject,item.subcategory,item.size,item.confirmed_course_materials,
    item.school,item.school_code,item.school_name,item.seller_name,item.zone,item.zone_code,item.country,'paused','pending');
  insert into public.wanted_listing_delivery(product_id,chat_id,seller_id) values(p_id,p_chat,auth.uid());
  return query select p_id;
end;
$$;

notify pgrst,'reload schema';
