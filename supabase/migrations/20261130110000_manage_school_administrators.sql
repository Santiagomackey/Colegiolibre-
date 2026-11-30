-- School roles are scoped to the institution. New profiles retain their 'user' role.
create or replace function public.manage_school_administrators(
  p_school uuid, p_action text default 'list', p_email text default null, p_user uuid default null)
returns table(account_id uuid, email text)
language plpgsql security definer set search_path = '' as $$
declare
  school public.schools%rowtype;
  codes text[];
  target uuid;
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Se requiere un administrador general.' using errcode='42501';
  end if;
  select * into strict school from public.schools where id=p_school;
  select array_agg(distinct upper(c)) into codes
    from unnest(array[school.community_code,school.code]) c
    where c is not null and not exists (
      select 1 from public.schools other where other.id <> p_school
      and upper(c) in (upper(other.code),upper(other.community_code))
    );
  if codes is null then raise exception 'Revisá los códigos compartidos de esta institución.'; end if;
  if p_action = 'grant' then
    select id into target from auth.users where lower(auth.users.email::text)=lower(trim(p_email)) and email_confirmed_at is not null;
    if target is null then raise exception 'No hay una cuenta con ese correo confirmado.'; end if;
    insert into public.school_admins(school_code,user_id,role,is_active)
    values (case when upper(school.community_code)=any(codes) then upper(school.community_code) else upper(school.code) end,target,'manager',true)
    on conflict (school_code,user_id) do update set is_active=true;
  elsif p_action = 'revoke' then
    if p_user is null then raise exception 'Seleccioná una cuenta.'; end if;
    if exists (select 1 from public.school_admins a where a.user_id=p_user and a.is_active and upper(a.school_code)=upper(school.code) and not (upper(a.school_code)=any(codes))) then
      raise exception 'Esta asignación histórica comparte un código. Revisala antes de quitar el permiso.';
    end if;
    update public.school_admins a set is_active=false where upper(a.school_code)=any(codes) and a.user_id=p_user;
  elsif p_action is distinct from 'list' then raise exception 'Acción inválida.';
  end if;
  return query select distinct u.id,u.email::text from public.school_admins a join auth.users u on u.id=a.user_id
    where a.is_active and (upper(a.school_code)=any(codes) or
      (upper(a.school_code)=upper(school.code) and exists (select 1 from public.institution_requests r where r.applicant_user_id=a.user_id and r.status='approved' and r.official_school_code=school.code)))
    order by 2;
end; $$;
revoke all on function public.manage_school_administrators(uuid,text,text,uuid) from public,anon;
grant execute on function public.manage_school_administrators(uuid,text,text,uuid) to authenticated;