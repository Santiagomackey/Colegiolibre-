-- Older clients can still send a school automatically. Fall back to the zone
-- when the seller's own school has no current institutional subscription.
create function public.enforce_listing_school_subscription()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.school_code is null or not exists (
    select 1
      from public.profiles p
      join public.schools s on s.is_active and s.code = (
        select c.code from public.schools c
        where c.is_active and (c.code = upper(btrim(p.school_code)) or c.community_code = upper(btrim(p.school_code)))
        order by (c.code = upper(btrim(p.school_code))) desc, c.code limit 1
      )
      join public.institution_requests r on r.official_school_code = s.code
      join public.institution_subscriptions sub on sub.request_id = r.id
     where p.id = new.user_id and upper(btrim(new.school_code)) = upper(btrim(p.school_code))
       and r.status = 'approved' and r.requested_plan in ('Institucional','Red Escolar')
       and sub.paid_through > now()
  ) then
    new.school_code := null;
    new.school := null;
    new.school_name := null;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_listing_school_subscription() from public, anon, authenticated;
create trigger products_check_school_subscription
before insert or update of school_code,school_name,school,user_id on public.products
for each row execute function public.enforce_listing_school_subscription();
