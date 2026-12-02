create table public.purchase_claims (
 order_id uuid primary key references public.purchase_orders(id),
 reason text not null check(reason in ('delivery','item','payment')),
 description text not null check(length(trim(description)) between 1 and 2000),
 created_at timestamptz not null default now(),
 reply text check(length(trim(reply)) between 1 and 2000),
 replied_at timestamptz, replied_by uuid
);
alter table public.purchase_claims enable row level security;
revoke all on public.purchase_claims from public,anon,authenticated;
create function public.buyer_purchase_claim(p_order uuid,p_reason text default null,p_description text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not exists(select from public.purchase_orders where id=p_order and buyer_id=auth.uid()) then raise exception 'Pedido no disponible.'; end if;
 if p_reason is not null then
 insert into public.purchase_claims(order_id,reason,description) values(p_order,p_reason,trim(p_description)) on conflict(order_id) do nothing;
 end if;
 select jsonb_build_object('reason',reason,'description',description,'reply',reply,'created_at',created_at,'replied_at',replied_at) into result from public.purchase_claims where order_id=p_order;
 return result;
end $$;
create function public.admin_purchase_claims(p_offset integer default 0) returns table(order_id uuid,product text,payment text,reason text,description text,created_at timestamptz,reply text,seller_id uuid)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from public.admins where user_id=auth.uid()) then raise exception 'Se requiere superadmin.'; end if;
 return query select c.order_id,o.product_title,o.payment_provider,c.reason,c.description,c.created_at,c.reply,o.seller_id
 from public.purchase_claims c join public.purchase_orders o on o.id=c.order_id
 order by (c.reply is null) desc,c.created_at desc,c.order_id limit 25 offset greatest(0,p_offset);
end $$;
create function public.reply_purchase_claim(p_order uuid,p_reply text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.admins where user_id=auth.uid()) then raise exception 'Se requiere superadmin.'; end if;
 if coalesce(length(trim(p_reply)),0) not between 1 and 2000 then raise exception 'Escribí una respuesta de hasta 2000 caracteres.'; end if;
 update public.purchase_claims set reply=trim(p_reply),replied_at=now(),replied_by=auth.uid() where order_id=p_order and reply is null;
 if not found then raise exception 'El reclamo ya fue atendido. Actualizá la bandeja.'; end if;
end $$;
revoke all on function public.buyer_purchase_claim(uuid,text,text),public.admin_purchase_claims(integer),public.reply_purchase_claim(uuid,text) from public,anon;
grant execute on function public.buyer_purchase_claim(uuid,text,text),public.admin_purchase_claims(integer),public.reply_purchase_claim(uuid,text) to authenticated;