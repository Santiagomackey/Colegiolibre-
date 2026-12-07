alter table public.institution_requests
  add column institutional_domain text,
  alter column contact_email drop not null,
  add constraint institution_requests_domain_format check (
    institutional_domain is null or (length(institutional_domain) <= 253 and institutional_domain ~ '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$')
  ),
  add constraint institution_requests_contact_or_domain check (
    contact_email is not null or institutional_domain is not null
  ) not valid;

CREATE OR REPLACE FUNCTION public.check_school_application()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if new.requested_plan='Comunidad' and tg_op='INSERT' then raise exception 'Seleccioná un plan institucional.'; end if;
 if tg_op='INSERT' then
   new.activated_at:=null; new.reviewed_by:=null; new.reviewed_at:=null;
 end if;
 if coalesce(length(trim(new.neighborhood)),0) not between 1 and 100
 or coalesce(length(trim(new.representative_name)),0) not between 2 and 120
 or coalesce(length(trim(new.representative_position)),0) not between 2 and 100
 or coalesce(new.submitted_cue,'') !~ '^([0-9]{7}|[0-9]{9})$'
 or (new.contact_email is not null and new.contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
 or coalesce(length(trim(new.official_school_name)),0)=0 then raise exception 'Completá los datos del colegio y del representante.'; end if;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.complete_pending_school_domain(p_id uuid, p_barrio text, p_cue text, p_name text, p_position text, p_domain text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 update public.institution_requests set neighborhood=p_barrio,submitted_cue=p_cue,representative_name=p_name,
 representative_position=p_position,institutional_domain=p_domain where id=p_id and applicant_user_id=auth.uid() and status='pending';
 if not found then raise exception 'Solicitud pendiente no encontrada.'; end if;
end $function$;
revoke all on function public.complete_pending_school_domain(uuid,text,text,text,text,text) from public, anon;
grant execute on function public.complete_pending_school_domain(uuid,text,text,text,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.request_institution_correction(p_id uuid, p_field text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not exists(select from public.admins where user_id=auth.uid()) then raise exception 'Se requiere superadmin.'; end if;
 if p_field is null or p_field not in ('submitted_cue','representative_name','representative_position','contact_email','institutional_domain','neighborhood')
 or coalesce(length(trim(p_note)),0) not between 1 and 500 then raise exception 'Elegí el campo y escribí una nota de hasta 500 caracteres.'; end if;
 update public.institution_requests set status='needs_correction',correction_field=p_field,correction_note=trim(p_note),correction_version=gen_random_uuid()
 where id=p_id and status='pending';
 if not found then raise exception 'La solicitud ya cambió de estado. Actualizá la bandeja.'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.resubmit_institution_correction(p_id uuid, p_version uuid, p_value text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.institution_requests%rowtype; v text:=trim(p_value);
begin
 select * into r from public.institution_requests where id=p_id and applicant_user_id=auth.uid() and status='needs_correction' and correction_version=p_version for update;
 if not found then raise exception 'Esta corrección ya no está pendiente. Actualizá Mis solicitudes.'; end if;
 if nullif(v,'') is null or (case r.correction_field
 when 'submitted_cue' then v !~ '^([0-9]{7}|[0-9]{9})$'
 when 'institutional_domain' then length(v)>254
 when 'contact_email' then length(v)>254 or v !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
 when 'representative_name' then length(v) not between 2 and 120
 when 'representative_position' then length(v) not between 2 and 100
 when 'neighborhood' then length(v)>100 else true end) then raise exception 'Revisá el valor ingresado.'; end if;
 update public.institution_requests set
 submitted_cue=case when correction_field='submitted_cue' then v else submitted_cue end,
 institutional_domain=case when correction_field='institutional_domain' then lower(regexp_replace(v,'^@','')) else institutional_domain end,
 contact_email=case when correction_field='contact_email' then v else contact_email end,
 representative_name=case when correction_field='representative_name' then v else representative_name end,
 representative_position=case when correction_field='representative_position' then v else representative_position end,
 neighborhood=case when correction_field='neighborhood' then v else neighborhood end,
 status='pending',correction_field=null,correction_note=null,correction_version=null where id=r.id;
end $function$;
