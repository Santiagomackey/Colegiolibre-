-- One entry per listing offered in a request chat, at its current price and availability.
create function public.my_wanted_offers(p_requests uuid[])
returns table(request_id uuid, offers jsonb)
language sql stable security invoker set search_path='' as $$
  with sent as (
    select distinct c.wanted_post_id, c.id as chat_id, p.id, p.title, p.price,
      p.condition, p.image_url, p.book_edition, p.isbn, p.category, p.school_name, p.location
    from public.wanted_posts w
    join public.conversations c on c.wanted_post_id=w.id and c.buyer_id=w.user_id
    join public.messages m on m.conversation_id=c.id and m.sender_id=c.seller_id
    join public.products p on p.id=m.offered_product_id and p.user_id=c.seller_id
    where w.user_id=auth.uid() and w.id=any(p_requests) and w.status='active'
      and p.status='available' and p.moderation_status='approved'
  )
  select s.wanted_post_id,jsonb_agg(to_jsonb(s)-'wanted_post_id' order by s.price,s.title,s.id)
  from sent s group by s.wanted_post_id
$$;
revoke all on function public.my_wanted_offers(uuid[]) from public,anon;
grant execute on function public.my_wanted_offers(uuid[]) to authenticated;
notify pgrst,'reload schema';
