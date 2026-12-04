create table public.wanted_share_links (
  token uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  materials uuid[] not null check (cardinality(materials) between 1 and 12),
  unique(owner_id,materials)
);
alter table public.wanted_share_links enable row level security;
revoke all on public.wanted_share_links from public, anon, authenticated;

create function public.create_wanted_share(p_materials uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  selected uuid[];
  result uuid;
begin
  if auth.uid() is null or coalesce(cardinality(p_materials),0) not between 1 and 12 then
    raise exception 'Elegí entre 1 y 12 materiales.';
  end if;
  select array_agg(id order by id) into selected from public.wanted_posts
    where id=any(p_materials) and user_id=auth.uid() and status='active';
  if coalesce(cardinality(selected),0) <> cardinality(p_materials) then
    raise exception 'Uno de los materiales ya no está disponible.';
  end if;
  insert into public.wanted_share_links(owner_id,materials) values(auth.uid(),selected)
    on conflict(owner_id,materials) do update set materials=excluded.materials returning token into result;
  return result;
end;
$$;
revoke all on function public.create_wanted_share(uuid[]) from public, anon;
grant execute on function public.create_wanted_share(uuid[]) to authenticated;

create function public.read_wanted_share(p_token uuid)
returns table(id uuid,title text,category text,pending boolean)
language sql stable security definer set search_path='' as $$
  select w.id,w.title::text,w.category::text,w.status='active'
  from public.wanted_share_links l join public.wanted_posts w
    on w.id=any(l.materials) and w.user_id=l.owner_id
  where l.token=p_token and w.status in ('active','closed')
  order by w.created_at,w.id
$$;
revoke all on function public.read_wanted_share(uuid) from public;
grant execute on function public.read_wanted_share(uuid) to anon,authenticated;

create function public.open_shared_wanted_chat(p_wanted_id uuid,p_token uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  post public.wanted_posts%rowtype;
  thread uuid;
begin
  select * into post from public.wanted_posts where id=p_wanted_id and status='active' and ((p_token is null and not match_private) or exists (
    select from public.wanted_share_links l where l.token=p_token and l.owner_id=wanted_posts.user_id
      and wanted_posts.id=any(l.materials))) for share;
  if actor is null or post.id is null or actor=post.user_id
    or not exists (select 1 from public.profiles p where p.id=actor and
      (post.scope not in ('school','both') or public.colego_verified_school(actor,post.school_code)))
    or public.account_can_trade(actor) is not true or public.account_can_trade(post.user_id) is not true
    or public.are_users_blocked(actor,post.user_id) then
    raise exception 'El pedido no está disponible para responder.';
  end if;
  select id into thread from public.conversations where wanted_post_id=post.id and seller_id=actor;
  if thread is null then
    insert into public.conversations(wanted_post_id,wanted_title,buyer_id,seller_id)
      values(post.id,post.title,post.user_id,actor)
      on conflict (wanted_post_id,seller_id) do nothing returning id into thread;
    if thread is null then
      select id into thread from public.conversations where wanted_post_id=post.id and seller_id=actor;
    end if;
  end if;
  return thread;
end;
$$;

revoke all on function public.open_shared_wanted_chat(uuid,uuid) from public,anon;
grant execute on function public.open_shared_wanted_chat(uuid,uuid) to authenticated;

create or replace function public.open_wanted_chat(p_wanted_id uuid) returns uuid
language sql security invoker set search_path='' as $$
  select public.open_shared_wanted_chat(p_wanted_id,null)
$$;
