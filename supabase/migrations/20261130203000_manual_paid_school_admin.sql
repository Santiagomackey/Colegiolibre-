create table public.school_admin_assignments (
 request_id uuid primary key references public.institution_requests on delete cascade,
 assigned_at timestamptz, assigned_by uuid references auth.users, assigned_to uuid references auth.users
);
alter table public.school_admin_assignments enable row level security;
revoke all on public.school_admin_assignments from public,anon,authenticated;
create or replace function public.activate_reviewed_school(p_request uuid) returns void language plpgsql security definer set search_path='' as $$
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
 insert into public.school_admin_assignments(request_id) values(r.id) on conflict do nothing;
 update public.institution_requests set activated_at=now() where id=r.id;
 perform public.create_institution_notification(r.applicant_user_id,'institution_approved','Solicitud lista para asignar','El equipo de ColeGo revisará la asignación de administrador para tu cuenta.','/instituciones?gestion=1',jsonb_build_object('institution_request_id',r.id));
end $$;
revoke all on function public.activate_reviewed_school(uuid) from public,anon,authenticated;

create function public.pending_paid_school_admins()
returns table(request_id uuid,school_name text,account_email text,contact_email text,representative text,email_confirmed boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select from public.admins where user_id=auth.uid()) then raise exception 'Se requiere superadmin.'; end if;
 return query select r.id,r.official_school_name,u.email::text,r.contact_email,r.representative_name,u.email_confirmed_at is not null
 from public.school_admin_assignments a join public.institution_requests r on r.id=a.request_id
 join auth.users u on u.id=r.applicant_user_id join public.institution_subscriptions sub on sub.request_id=r.id and sub.user_id=u.id
 where a.assigned_at is null and r.status='approved' and sub.paid_through>now() order by r.activated_at;
end $$;
create function public.assign_paid_school_admin(p_request uuid,p_email text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); buyer uuid; school uuid; address text; code text;
begin
 if not exists(select from public.admins where user_id=actor) then raise exception 'Se requiere superadmin.'; end if;
 select r.applicant_user_id,s.id,u.email,s.code into buyer,school,address,code
 from public.school_admin_assignments a join public.institution_requests r on r.id=a.request_id
 join public.schools s on s.code=r.official_school_code join auth.users u on u.id=r.applicant_user_id
 join public.institution_subscriptions sub on sub.request_id=r.id and sub.user_id=u.id and sub.school_id=s.id
 where a.request_id=p_request and a.assigned_at is null and r.status='approved' and sub.paid_through>now()
 and u.email_confirmed_at is not null and lower(u.email)=lower(trim(p_email)) for update of a,u,sub;
 if not found then raise exception 'Revisá el estado, el pago y el correo confirmado antes de asignar.'; end if;
 perform public.manage_school_administrators(school,'grant',address,null);
 update public.school_admin_assignments set assigned_at=now(),assigned_by=actor,assigned_to=buyer where request_id=p_request;
 perform public.create_institution_notification(buyer,'institution_approved','Ya sos administrador del colegio','Ya podés personalizar el portal.','/portal-colegio?edit=1&code='||code,jsonb_build_object('institution_request_id',p_request));
end $$;
revoke all on function public.pending_paid_school_admins(),public.assign_paid_school_admin(uuid,text) from public,anon;
grant execute on function public.pending_paid_school_admins(),public.assign_paid_school_admin(uuid,text) to authenticated;