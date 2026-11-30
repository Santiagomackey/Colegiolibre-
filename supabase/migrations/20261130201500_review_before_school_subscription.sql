create type public.colego_role as enum ('super_admin','school_admin','school_moderator','student');

alter table public.institution_requests
 add column neighborhood text, add column submitted_cue text,
 add column representative_name text, add column representative_position text,
 add column activated_at timestamptz;
-- Existing approved registrations went through the original provisioning procedure.
update public.institution_requests set activated_at=coalesce(reviewed_at,created_at) where status='approved';

create function public.check_school_application() returns trigger language plpgsql set search_path='' as $$
begin
 if new.requested_plan='Comunidad' and tg_op='INSERT' then raise exception 'Seleccioná un plan institucional.'; end if;
 if tg_op='INSERT' then
   new.activated_at:=null; new.reviewed_by:=null; new.reviewed_at:=null;
 end if;
 if coalesce(length(trim(new.neighborhood)),0) not between 1 and 100
 or coalesce(length(trim(new.representative_name)),0) not between 2 and 120
 or coalesce(length(trim(new.representative_position)),0) not between 2 and 100
 or coalesce(new.submitted_cue,'') !~ '^([0-9]{7}|[0-9]{9})$'
 or coalesce(new.contact_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 or coalesce(length(trim(new.official_school_name)),0)=0 then raise exception 'Completá los datos del colegio y del representante.'; end if;
 return new;
end $$;
create trigger check_school_application before insert or update of neighborhood,submitted_cue,representative_name,representative_position,contact_email on public.institution_requests for each row execute function public.check_school_application();

create function public.complete_pending_school_application(p_id uuid,p_barrio text,p_cue text,p_name text,p_position text,p_email text)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.institution_requests set neighborhood=p_barrio,submitted_cue=p_cue,representative_name=p_name,
 representative_position=p_position,contact_email=p_email where id=p_id and applicant_user_id=auth.uid() and status='pending';
 if not found then raise exception 'Solicitud pendiente no encontrada.'; end if;
end $$;

create table public.school_moderators(school_id uuid references public.schools on delete cascade,user_id uuid references auth.users on delete cascade,primary key(school_id,user_id));
alter table public.school_moderators enable row level security;
revoke all on public.school_moderators from public,anon,authenticated;
grant select,insert,delete on public.school_moderators to service_role;

create function public.my_school_role(p_school uuid default null) returns public.colego_role language sql stable security definer set search_path='' as $$
 select (case when exists(select from public.admins where user_id=auth.uid()) then 'super_admin'
 when exists(select from public.school_admins a join public.schools s on s.id=p_school
 where a.user_id=auth.uid() and a.is_active and upper(a.school_code) in (upper(s.community_code),upper(s.code))
 and not exists(select from public.schools other where other.id<>s.id and upper(a.school_code) in (upper(other.code),upper(other.community_code)))) then 'school_admin'
 when exists(select from public.school_moderators where school_id=p_school and user_id=auth.uid()) then 'school_moderator' else 'student' end)::public.colego_role
$$;

create function public.set_portal_moderator(p_school uuid,p_email text,p_grant boolean) returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 select id into strict target from auth.users where lower(email)=lower(trim(p_email)) and email_confirmed_at is not null;
 if p_grant then insert into public.school_moderators values(p_school,target) on conflict do nothing;
 else delete from public.school_moderators where school_id=p_school and user_id=target; end if;
end $$;
revoke all on function public.set_portal_moderator(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.set_portal_moderator(uuid,text,boolean) to service_role;

create function public.activate_reviewed_school(p_request uuid) returns void language plpgsql security definer set search_path='' as $$
declare r public.institution_requests%rowtype; slug text;
begin
 select * into strict r from public.institution_requests where id=p_request for update;
 if r.status<>'approved' or r.activated_at is not null then return; end if;
 if r.requested_plan<>'Comunidad' and not exists(select from public.institution_subscriptions sub where sub.request_id=r.id and sub.user_id=r.applicant_user_id and sub.paid_through>now()) then return; end if;
 slug:=upper(r.requested_code);
 update public.schools set community_code=slug,short_name=r.short_name, display_name=r.official_school_name,
 contact_email=r.contact_email,primary_color=r.primary_color,secondary_color=r.secondary_color,accent_color=r.accent_color,
 portal_enabled=true,membership_status='active',is_active=true,updated_at=now() where code=r.official_school_code;
 if not found then raise exception 'Colegio inexistente.'; end if;
 insert into public.school_admins(school_code,user_id,role,is_active) values(slug,r.applicant_user_id,'manager',true)
 on conflict(school_code,user_id) do update set role='manager',is_active=true;
 update public.institution_requests set activated_at=now() where id=r.id;
 perform public.create_institution_notification(r.applicant_user_id,'institution_approved','Tu colegio está activo','Ya podés administrar el portal de tu colegio.','/portal-colegio?edit=1&code='||r.official_school_code,jsonb_build_object('institution_request_id',r.id));
end $$;
revoke all on function public.activate_reviewed_school(uuid) from public,anon,authenticated;
create function public.school_payment_activation() returns trigger language plpgsql security definer set search_path='' as $$
begin perform public.activate_reviewed_school(new.request_id); return new; end $$;
create trigger school_payment_activation after insert or update of paid_through on public.institution_subscriptions for each row when(new.paid_through>now()) execute function public.school_payment_activation();

create or replace function public.approve_institution_request(p_request_id uuid) returns text language plpgsql security definer set search_path='' as $$
declare r public.institution_requests%rowtype; s public.schools%rowtype; slug text;
begin
 if not exists(select from public.admins where user_id=auth.uid()) then raise exception 'Se requiere superadmin.'; end if;
 select * into strict r from public.institution_requests where id=p_request_id for update;
 if r.status<>'pending' then raise exception 'Solicitud ya revisada.'; end if;
 select * into strict s from public.schools where code=r.official_school_code for update;
 if r.requested_plan<>'Comunidad' and (r.representative_position is null or r.submitted_cue is null) then raise exception 'El representante debe completar sus datos desde el formulario.'; end if;
 if s.cue is not null and r.submitted_cue is not null and not (r.submitted_cue=s.cue or (length(r.submitted_cue)=7 and r.submitted_cue=left(s.cue,7))) then raise exception 'El CUE no coincide con el colegio seleccionado.'; end if;
 slug:=upper(r.requested_code);
 if slug is null or slug !~ '^[A-Z0-9_-]{1,50}$' then raise exception 'Dirección del portal inválida.'; end if;
 perform pg_advisory_xact_lock(hashtext(slug));
 if exists(select from public.schools where id<>s.id and slug in (upper(code),upper(community_code)))
 or exists(select from public.institution_requests i where i.status='approved' and i.activated_at is null and (upper(i.requested_code)=slug or i.official_school_code=s.code)) then raise exception 'Hay otro portal o una solicitud aprobada con esos datos.'; end if;
 update public.institution_requests set status='approved',reviewed_by=auth.uid(),reviewed_at=now() where id=r.id;
 perform public.activate_reviewed_school(r.id);
 if exists(select from public.institution_requests where id=r.id and activated_at is null) then
 perform public.create_institution_notification(r.applicant_user_id,'institution_approved','Solicitud aprobada','Ya podés pagar la suscripción de tu colegio.','/instituciones?gestion=1',jsonb_build_object('institution_request_id',r.id));
 end if;
 return lower(slug);
end $$;
revoke all on function public.my_school_role(uuid),public.complete_pending_school_application(uuid,text,text,text,text,text) from public,anon;
grant execute on function public.my_school_role(uuid),public.complete_pending_school_application(uuid,text,text,text,text,text) to authenticated;
create or replace function public.withdraw_unpaid_school_registration() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.institution_requests set status='withdrawn' where id=new.request_id and activated_at is null and status in ('pending','approved');
 return new;
end $$;

CREATE OR REPLACE FUNCTION public.manage_school_administrators(p_school uuid, p_action text DEFAULT 'list'::text, p_email text DEFAULT NULL::text, p_user uuid DEFAULT NULL::uuid)
 RETURNS TABLE(account_id uuid, email text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if not exists(select from public.institution_subscriptions sub join public.institution_requests r on r.id=sub.request_id
      where r.official_school_code=school.code and r.status='approved' and sub.paid_through>now()) then
      raise exception 'Se requiere una suscripción aprobada y paga para asignar administradores.';
    end if;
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
end; $function$
;
