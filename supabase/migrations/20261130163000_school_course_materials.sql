create table public.school_course_materials (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  course text not null check (length(course) between 1 and 60),
  title text not null check (length(title) between 3 and 120),
  edition text not null default '' check (length(edition)<=80),
  unique(school_id,course,title,edition)
);
create table public.school_material_owned (
  material_id uuid not null references public.school_course_materials on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  primary key(material_id,user_id)
);
alter table public.school_course_materials enable row level security;
alter table public.school_material_owned enable row level security;
revoke all on public.school_course_materials,public.school_material_owned from public,anon,authenticated;
grant select,insert,delete on public.school_course_materials,public.school_material_owned to service_role;
alter table public.wanted_posts add column course_material_id uuid references public.school_course_materials on delete set null;
create unique index wanted_active_course_material on public.wanted_posts(user_id,course_material_id) where course_material_id is not null and status='active';

create function public.school_material_list(p_school uuid,p_user uuid,p_codes text[])
returns table(id uuid,course text,title text,edition text,owned boolean,watching boolean,products jsonb)
language sql stable set search_path='' as $$
 select m.id,m.course,m.title,m.edition,
 exists(select from public.school_material_owned o where o.material_id=m.id and o.user_id=p_user),
 exists(select from public.wanted_posts w where w.course_material_id=m.id and w.user_id=p_user and w.status='active'),
 coalesce((select jsonb_agg(to_jsonb(matches)) from (
 select p.id,p.title,p.price from public.products p where p.school_code=any(p_codes)
 and p.status='available' and (p.moderation_status='approved' or p.moderation_status is null)
 and p.user_id is distinct from p_user
 and strpos(lower(p.title),lower(m.title))>0
 and (m.edition='' or strpos(lower(concat_ws(' ',p.book_edition,p.title)),lower(m.edition))>0)
 order by p.created_at desc,p.id limit 10) matches),'[]'::jsonb)
 from public.school_course_materials m where m.school_id=p_school order by m.course,m.title,m.id
$$;
create function public.watch_course_material(p_school uuid,p_material uuid,p_user uuid,p_codes text[])
returns boolean language sql set search_path='' as $$
 with saved as (insert into public.wanted_posts(user_id,title,query,scope,school_code,school_name,zone_code,match_edition,match_private,course_material_id)
 select p_user,m.title,m.title,'school',p.school_code,s.name,p.zone_code,nullif(m.edition,''),true,m.id
 from public.school_course_materials m join public.schools s on s.id=m.school_id
 join public.profiles p on p.id=p_user and p.school_code=any(p_codes)
 where m.id=p_material and m.school_id=p_school
 on conflict (user_id,course_material_id) where course_material_id is not null and status='active' do nothing returning id)
 select exists(select from saved) or exists(select from public.wanted_posts w where w.user_id=p_user and w.course_material_id=p_material and w.status='active')
$$;
revoke all on function public.school_material_list(uuid,uuid,text[]),public.watch_course_material(uuid,uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.school_material_list(uuid,uuid,text[]),public.watch_course_material(uuid,uuid,uuid,text[]) to service_role;