create or replace function public.directory_normalized(value text)
returns text language sql immutable strict parallel safe set search_path = pg_catalog as $$
 select trim(regexp_replace(translate(lower(value),'áéíóúüñ','aeiouun'),'[^a-z0-9]+',' ','g'))
$$;

create or replace function public.directory_school_key(community text, official text, province text, city text, address text, code text)
returns text language plpgsql immutable parallel safe set search_path = pg_catalog,public as $$
declare
 base text := public.directory_normalized(official);
 street text := public.directory_normalized(address);
 place text := public.directory_normalized(city);
 region text := public.directory_normalized(province);
begin
 if nullif(trim(community),'') is not null then return 'community:' || community; end if;
 base := trim(regexp_replace(base,'\m((nivel|educacion|escuela|colegio) )?(primari[ao]|secundari[ao])\M',' ','g'));
 base := trim(regexp_replace(base,'\s+',' ','g'));
 street := regexp_replace(street,'^(avda|av|avenida|calle) ','');
 -- En el padrón la misma calle puede incluir las entrecalles antes de la altura.
 street := regexp_replace(street,'^(.+?) e (.+) ([0-9]+)$','\1 \3');
 if base ~ '[a-z]{3}' and base !~ '^(escuela|colegio|instituto|de|nro|numero)$'
    and place <> '' and region <> '' and street ~ '[a-z]' and street ~ '[0-9]' then
   return 'site:' || region || '|' || place || '|' || street || '|' || base;
 end if;
 return 'record:' || code;
end $$;

alter table public.schools add column directory_group text generated always as
(public.directory_school_key(community_code,name,province,city,address,code)) stored;
create index schools_directory_group_idx on public.schools(directory_group);

create or replace function public.search_schools(p_query text,p_limit integer default 18)
returns table(school_id uuid,code text,cue text,name text,province text,city text,zone_code text,address text,education_levels text[])
language sql stable security definer set search_path=public,extensions,pg_temp as $$
 with input as (select public.normalize_school_search(p_query) as term),
 hits as (
  select s.directory_group, min(case when s.cue = i.term then 0
    when public.normalize_school_search(s.name) = i.term then 1
    when s.search_text like i.term || '%' then 2 else 3 end) as rank,
    max(similarity(s.search_text,i.term)) as score
  from public.schools s cross join input i
  where length(i.term)>=2 and s.is_active and
    (s.search_text like '%' || i.term || '%' or s.search_text % i.term)
  group by s.directory_group
  order by rank,score desc,s.directory_group limit least(greatest(coalesce(p_limit,18),1),30)
 )
 select s.id,coalesce(nullif(s.community_code,''),s.code),s.cue,
   coalesce(nullif(s.display_name,''),s.name),s.province,s.city,s.zone_code,s.address,s.education_levels
 from hits h cross join input i cross join lateral (
   select m.* from public.schools m where m.is_active and m.directory_group=h.directory_group
   order by (m.cue=i.term) desc nulls last, m.portal_enabled desc nulls last,m.code,m.id limit 1
 ) s order by h.rank,h.score desc,h.directory_group
$$;