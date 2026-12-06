create function public.listing_request_details(p_chat uuid)
returns table(title text,category text,edition text,isbn text)
language sql stable security definer set search_path='' as $$
  select w.title,w.category,w.match_edition,w.match_isbn
  from public.conversations c join public.wanted_posts w on w.id=c.wanted_post_id
  where c.id=p_chat and c.seller_id=auth.uid() and w.status='active'
    and public.account_can_trade(c.seller_id) and public.account_can_trade(c.buyer_id)
    and not public.are_users_blocked(c.seller_id,c.buyer_id)
    and (w.scope not in ('school','both') or public.colego_verified_school(c.seller_id,w.school_code))
$$;
revoke all on function public.listing_request_details(uuid) from public,anon;
grant execute on function public.listing_request_details(uuid) to authenticated;

create table public.wanted_listing_delivery(
  product_id uuid primary key references public.products(id) on delete cascade,
  chat_id uuid not null references public.conversations(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  delivered boolean not null default false
);
alter table public.wanted_listing_delivery enable row level security;
revoke all on public.wanted_listing_delivery from public,anon,authenticated;
grant select,insert(product_id,chat_id,seller_id) on public.wanted_listing_delivery to authenticated;
create policy "Seller reads own deliveries" on public.wanted_listing_delivery for select to authenticated using(seller_id=auth.uid());
create policy "Queue own pending publication" on public.wanted_listing_delivery for insert to authenticated
with check(seller_id=auth.uid() and exists(select from public.listing_request_details(chat_id))
  and exists(select from public.products p where p.id=product_id and p.user_id=auth.uid() and p.moderation_status='pending'));

create function public.publish_wanted_listing(p_chat uuid,p_id uuid,p_listing jsonb)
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
    image_url,image_urls,location,custom_location,school_level,school_year,subject,subcategory,size,
    school,school_code,school_name,seller_name,zone,zone_code,country,status,moderation_status)
  values(p_id,auth.uid(),item.title,item.category,item.condition,item.price,item.description,item.bundle_contents,item.book_edition,item.isbn,
    item.image_url,item.image_urls,item.location,item.custom_location,item.school_level,item.school_year,item.subject,item.subcategory,item.size,
    item.school,item.school_code,item.school_name,item.seller_name,item.zone,item.zone_code,item.country,'paused','pending');
  insert into public.wanted_listing_delivery(product_id,chat_id,seller_id) values(p_id,p_chat,auth.uid());
  return query select p_id;
end;
$$;
revoke all on function public.publish_wanted_listing(uuid,uuid,jsonb) from public,anon;
grant execute on function public.publish_wanted_listing(uuid,uuid,jsonb) to authenticated;

create or replace function public.validate_chat_listing_offer() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  listing_title text;
begin
  if tg_op='UPDATE' then
    if new.offered_product_id is not null and new.offered_product_id is distinct from old.offered_product_id then
      raise exception 'La publicación de un mensaje no se puede cambiar.';
    end if;
    return new;
  end if;
  if new.offered_product_id is null then return new; end if;
  select p.title into listing_title from public.products p
    join public.conversations c on c.id=new.conversation_id and c.seller_id=p.user_id
    join public.wanted_posts w on w.id=c.wanted_post_id and w.status='active'
    where p.id=new.offered_product_id and p.user_id=new.sender_id and (new.sender_id=auth.uid() or (
        pg_trigger_depth()>1 and exists(select from public.wanted_listing_delivery d
          where d.product_id=p.id and d.chat_id=c.id and d.seller_id=p.user_id and not d.delivered)))
      and p.status='available' and p.moderation_status='approved'
    for share of p,w;
  if not found then raise exception 'El material o el pedido ya no está disponible.'; end if;
  new.body := 'Te ofrezco ' || listing_title;
  return new;
end;
$$;

create function public.deliver_approved_wanted_listing() returns trigger
language plpgsql security definer set search_path='' as $$
declare delivery public.wanted_listing_delivery%rowtype;
begin
  select d.* into delivery from public.wanted_listing_delivery d
    join public.conversations c on c.id=d.chat_id and c.seller_id=d.seller_id
    join public.wanted_posts w on c.wanted_post_id=w.id
    where d.product_id=new.id and d.seller_id=new.user_id and not d.delivered and w.status='active'
      and public.account_can_trade(c.seller_id) and public.account_can_trade(c.buyer_id)
      and not public.are_users_blocked(c.seller_id,c.buyer_id)
      and (w.scope not in ('school','both') or public.colego_verified_school(c.seller_id,w.school_code))
    for update of d for share of w;
  if found then
    insert into public.messages(conversation_id,sender_id,offered_product_id,body)
      values(delivery.chat_id,delivery.seller_id,new.id,'Te ofrezco '||new.title);
    update public.wanted_listing_delivery set delivered=true where product_id=new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.deliver_approved_wanted_listing() from public,anon,authenticated;
create trigger deliver_wanted_listing after update of status,moderation_status on public.products for each row
  when(new.status='available' and new.moderation_status='approved')
  execute function public.deliver_approved_wanted_listing();
notify pgrst,'reload schema';
