alter table public.messages add column offered_product_id uuid
  references public.products(id) on delete set null;
create index messages_offered_product_idx on public.messages(offered_product_id)
  where offered_product_id is not null;

create function public.validate_chat_listing_offer() returns trigger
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
    where p.id=new.offered_product_id and p.user_id=new.sender_id and new.sender_id=auth.uid()
      and p.status='available' and p.moderation_status='approved'
    for share of p,w;
  if not found then raise exception 'El material o el pedido ya no está disponible.'; end if;
  new.body := 'Te ofrezco ' || listing_title;
  return new;
end;
$$;
revoke all on function public.validate_chat_listing_offer() from public,anon,authenticated;
create trigger validate_listing_offer before insert or update of offered_product_id on public.messages
  for each row execute function public.validate_chat_listing_offer();
notify pgrst,'reload schema';
