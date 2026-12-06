alter table public.school_course_materials add column guidance text not null default '' check(length(guidance)<=240);
grant update(course,title,school_id,edition,guidance) on public.school_course_materials to service_role;

create function public.official_material_list(p_school uuid,p_user uuid,p_codes text[])
returns table(id uuid,course text,title text,edition text,owned boolean,watching boolean,products jsonb,guidance text)
language sql stable set search_path='' as $$
 select l.*,m.guidance from public.school_material_list(p_school,p_user,p_codes) l
 join public.school_course_materials m on m.id=l.id order by l.course,l.title,l.id
$$;

create function public.watch_missing_course_materials(p_school uuid,p_user uuid,p_codes text[],p_course text)
returns integer language plpgsql set search_path='' as $$
declare material record; added integer:=0;
begin
  if not exists(select from public.profiles where id=p_user and school_code=any(p_codes)) then return -1; end if;
  for material in select id from public.school_material_list(p_school,p_user,p_codes)
    where course=p_course and not owned and not watching and jsonb_array_length(products)=0 order by id
  loop
    if public.watch_course_material(p_school,material.id,p_user,p_codes) then added:=added+1; end if;
  end loop;
  return added;
end;
$$;
revoke all on function public.official_material_list(uuid,uuid,text[]), public.watch_missing_course_materials(uuid,uuid,text[],text) from public,anon,authenticated;
grant execute on function public.official_material_list(uuid,uuid,text[]), public.watch_missing_course_materials(uuid,uuid,text[],text) to service_role;
notify pgrst,'reload schema';
