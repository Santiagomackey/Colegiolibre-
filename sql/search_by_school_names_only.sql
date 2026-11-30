alter table public.schools add column directory_names text generated always as
(' ' || public.directory_normalized(coalesce(name,'') || ' ' || coalesce(display_name,'') || ' ' || coalesce(short_name,'') || ' ' || coalesce(aliases,''))) stored;
create index schools_directory_names_trgm on public.schools using gin (directory_names extensions.gin_trgm_ops);

create or replace function public.search_schools(p_query text,p_limit integer default 18)
returns table(school_id uuid,code text,cue text,name text,province text,city text,zone_code text,address text,education_levels text[])
language sql stable security definer set search_path=public,extensions,pg_temp as $$
 with input as (select public.normalize_school_search(p_query) as term),
 hits as (
  select s.directory_group, min(case when public.directory_normalized(s.name) = i.term then 0
    when public.directory_normalized(s.display_name) = i.term then 1
    when s.directory_names like '% ' || i.term || '%' then 2 else 3 end) as rank,
    max(similarity(public.directory_normalized(s.name),i.term)) as score
  from public.schools s cross join input i
  where length(i.term)>=2 and s.is_active and
    s.directory_names like '% ' || split_part(i.term,' ',1) || '%'
    and not exists (select 1 from unnest(string_to_array(i.term,' ')) word where s.directory_names not like '% ' || word || '%')
  group by s.directory_group
  order by rank,score desc,s.directory_group limit least(greatest(coalesce(p_limit,18),1),30)
 )
 select s.id,coalesce(nullif(s.community_code,''),s.code),s.cue,
   coalesce(nullif(s.display_name,''),s.name),s.province,s.city,s.zone_code,s.address,s.education_levels
 from hits h cross join input i cross join lateral (
   select m.* from public.schools m where m.is_active and m.directory_group=h.directory_group
   order by m.portal_enabled desc nulls last,m.code,m.id limit 1
 ) s order by h.rank,h.score desc,h.directory_group
$$;