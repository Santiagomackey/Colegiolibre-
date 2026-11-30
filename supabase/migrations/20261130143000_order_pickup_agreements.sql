create table public.order_pickup_agreements (
  order_id uuid primary key references public.purchase_orders(id) on delete cascade,
  proposed_by uuid not null,
  meeting_at timestamptz not null,
  place text not null check(length(place) between 1 and 160),
  confirmed boolean not null default false,
  revision integer not null check(revision > 0)
);
alter table public.order_pickup_agreements enable row level security;
revoke all on public.order_pickup_agreements from public,anon,authenticated;

create function public.read_order_pickups(p_orders uuid[] default null,p_chat uuid default null)
returns table(order_id uuid,title text,meeting_at timestamptz,place text,confirmed boolean,can_confirm boolean,revision integer)
language sql stable security definer set search_path='' as $$
  select o.id,o.product_title,p.meeting_at,p.place,coalesce(p.confirmed,false),
    coalesce(not p.confirmed and p.proposed_by<>auth.uid(),false),coalesce(p.revision,0)
  from public.purchase_orders o left join public.order_pickup_agreements p on p.order_id=o.id
  where auth.uid() in (o.buyer_id,o.seller_id) and o.status='paid'
    and (o.id=any(p_orders) or o.conversation_id=p_chat)
  order by o.created_at desc
$$;

create function public.change_order_pickup(p_order uuid,p_revision integer,p_action text,p_when timestamptz default null,p_place text default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  o public.purchase_orders%rowtype;
  p public.order_pickup_agreements%rowtype;
  actor uuid := auth.uid();
  description text;
begin
  select * into o from public.purchase_orders where id=p_order and actor in (buyer_id,seller_id) for update;
  if not found or o.status<>'paid' then raise exception 'Solo se puede coordinar una compra pagada entre sus participantes.'; end if;
  if not exists(select 1 from public.conversations c where c.id=o.conversation_id and c.buyer_id=o.buyer_id and c.seller_id=o.seller_id
    and public.account_can_trade(c.buyer_id) and public.account_can_trade(c.seller_id) and not public.are_users_blocked(c.buyer_id,c.seller_id))
  then raise exception 'La conversación no está disponible.'; end if;
  select * into p from public.order_pickup_agreements where order_id=o.id;
  if p_revision is distinct from coalesce(p.revision,0) then raise exception 'La propuesta cambió. Revisá el último horario.'; end if;
  if p_action='propose' then
    if p_when is null or not isfinite(p_when) or p_when<=now() or coalesce(length(btrim(p_place)),0) not between 1 and 160
    then raise exception 'Elegí un horario futuro y un lugar de hasta 160 caracteres.'; end if;
    insert into public.order_pickup_agreements values(o.id,actor,p_when,btrim(p_place),false,p_revision+1)
    on conflict(order_id) do update set proposed_by=excluded.proposed_by, meeting_at=excluded.meeting_at,
      place=excluded.place,confirmed=false,revision=excluded.revision returning * into p;
    description:='Propuesta de retiro (pendiente de confirmación)';
  elsif p_action='confirm' then
    if p.order_id is null or p.confirmed or actor=p.proposed_by or p.meeting_at<=now() then raise exception 'Esta propuesta no se puede confirmar.'; end if;
    update public.order_pickup_agreements set confirmed=true,revision=revision+1 where order_id=o.id;
    description:='Retiro coordinado';
  else raise exception 'Acción inválida.';
  end if;
  insert into public.messages(conversation_id,sender_id,body) values(o.conversation_id,actor,
    description || ' · ' || left(o.product_title,180) || ' · ' || to_char(p.meeting_at at time zone 'America/Argentina/Buenos_Aires','DD/MM/YYYY HH24:MI') || ' (hora argentina) · ' || p.place);
end $$;
revoke all on function public.read_order_pickups(uuid[],uuid),public.change_order_pickup(uuid,integer,text,timestamptz,text) from public,anon;
grant execute on function public.read_order_pickups(uuid[],uuid),public.change_order_pickup(uuid,integer,text,timestamptz,text) to authenticated;