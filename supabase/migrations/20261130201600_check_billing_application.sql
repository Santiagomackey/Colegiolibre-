create function public.check_billing_application() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select from public.institution_requests r join public.schools s on s.code=r.official_school_code
   where r.id=new.request_id and r.applicant_user_id=new.user_id and r.status='approved' and s.id=new.school_id)
 then raise exception 'Se requiere la aprobación del representante antes de iniciar el cobro.'; end if;
 return new;
end $$;
create trigger check_billing_application before insert on public.institution_subscriptions for each row execute function public.check_billing_application();