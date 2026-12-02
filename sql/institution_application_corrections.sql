alter table public.institution_requests drop constraint institution_requests_status_check,
 add constraint institution_requests_status_check check(status in ('pending','approved','rejected','withdrawn','needs_correction')),
 add column correction_field text, add column correction_note text, add column correction_version uuid;
create unique index institution_requests_one_open_school_idx on public.institution_requests(upper(official_school_code)) where status in ('pending','needs_correction');
drop index public.institution_requests_one_pending_school_idx;

create function public.request_institution_correction(p_id uuid,p_field text,p_note text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.admins where user_id=auth.uid()) then raise exception 'Se requiere superadmin.'; end if;
 if p_field is null or p_field not in ('submitted_cue','representative_name','representative_position','contact_email','neighborhood')
 or coalesce(length(trim(p_note)),0) not between 1 and 500 then raise exception 'Elegí el campo y escribí una nota de hasta 500 caracteres.'; end if;
 update public.institution_requests set status='needs_correction',correction_field=p_field,correction_note=trim(p_note),correction_version=gen_random_uuid()
 where id=p_id and status='pending';
 if not found then raise exception 'La solicitud ya cambió de estado. Actualizá la bandeja.'; end if;
end $$;

create function public.resubmit_institution_correction(p_id uuid,p_version uuid,p_value text) returns void
language plpgsql security definer set search_path='' as $$
declare r public.institution_requests%rowtype; v text:=trim(p_value);
begin
 select * into r from public.institution_requests where id=p_id and applicant_user_id=auth.uid() and status='needs_correction' and correction_version=p_version for update;
 if not found then raise exception 'Esta corrección ya no está pendiente. Actualizá Mis solicitudes.'; end if;
 if nullif(v,'') is null or (case r.correction_field
 when 'submitted_cue' then v !~ '^([0-9]{7}|[0-9]{9})$'
 when 'contact_email' then length(v)>254 or v !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
 when 'representative_name' then length(v) not between 2 and 120
 when 'representative_position' then length(v) not between 2 and 100
 when 'neighborhood' then length(v)>100 else true end) then raise exception 'Revisá el valor ingresado.'; end if;
 update public.institution_requests set
 submitted_cue=case when correction_field='submitted_cue' then v else submitted_cue end,
 contact_email=case when correction_field='contact_email' then v else contact_email end,
 representative_name=case when correction_field='representative_name' then v else representative_name end,
 representative_position=case when correction_field='representative_position' then v else representative_position end,
 neighborhood=case when correction_field='neighborhood' then v else neighborhood end,
 status='pending',correction_field=null,correction_note=null,correction_version=null where id=r.id;
end $$;
revoke all on function public.request_institution_correction(uuid,text,text),public.resubmit_institution_correction(uuid,uuid,text) from public,anon;
grant execute on function public.request_institution_correction(uuid,text,text),public.resubmit_institution_correction(uuid,uuid,text) to authenticated;