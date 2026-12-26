begin;

alter table public.tenant_users
  add column can_override_expired_attendance boolean not null default false;

create table public.attendance_records (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id uuid not null,
  branch_id uuid not null,
  member_id uuid not null,
  subscription_id uuid not null,
  checked_in_at timestamptz not null default now(),
  checked_in_by uuid not null references public.users(id) on delete restrict,
  checked_out_at timestamptz,
  checked_out_by uuid references public.users(id) on delete restrict,
  override_used boolean not null default false,
  override_reason text,
  checkin_source varchar(20) not null default 'manual'
    check (checkin_source in ('manual', 'biometric')),
  source_reference varchar(120),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, member_id)
    references public.members (tenant_id, id) on delete restrict,
  foreign key (tenant_id, branch_id)
    references public.branches (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subscription_id)
    references public.member_subscriptions (tenant_id, id) on delete restrict,
  check ((checked_out_at is null) = (checked_out_by is null)),
  check (
    (override_used and nullif(pg_catalog.btrim(override_reason), '') is not null)
    or (not override_used and override_reason is null)
  )
);

create unique index attendance_one_open_checkin_per_member_uidx
  on public.attendance_records (tenant_id, member_id)
  where checked_out_at is null;
create index attendance_branch_checkin_date_idx
  on public.attendance_records (tenant_id, branch_id, checked_in_at desc);
create index attendance_member_checkin_date_idx
  on public.attendance_records (tenant_id, member_id, checked_in_at desc);

create table public.attendance_override_audit (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id uuid not null,
  branch_id uuid not null,
  attendance_id uuid not null,
  member_id uuid not null,
  subscription_id uuid not null,
  staff_user_id uuid not null references public.users(id) on delete restrict,
  reason text not null check (pg_catalog.length(pg_catalog.btrim(reason)) >= 3),
  occurred_at timestamptz not null default now(),
  unique (attendance_id),
  foreign key (tenant_id, branch_id)
    references public.branches (tenant_id, id) on delete restrict,
  foreign key (tenant_id, attendance_id)
    references public.attendance_records (tenant_id, id) on delete restrict,
  foreign key (tenant_id, member_id)
    references public.members (tenant_id, id) on delete restrict,
  foreign key (tenant_id, subscription_id)
    references public.member_subscriptions (tenant_id, id) on delete restrict
);
create index attendance_override_audit_branch_time_idx
  on public.attendance_override_audit (tenant_id, branch_id, occurred_at desc);

create table public.attendance_permission_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  tenant_user_id uuid not null references public.tenant_users(id) on delete restrict,
  target_user_id uuid not null references public.users(id) on delete restrict,
  changed_by uuid not null references public.users(id) on delete restrict,
  permission_enabled boolean not null,
  occurred_at timestamptz not null default now()
);
create index attendance_permission_events_tenant_time_idx
  on public.attendance_permission_events (tenant_id, occurred_at desc);

create or replace function public.is_gym_owner_for_tenant(p_tenant_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1 from public.users u
    join public.tenant_users tu on tu.user_id = u.id
    join public.roles r on r.id = tu.role_id
    where u.auth_user_id = auth.uid() and u.status = 'active'
      and tu.tenant_id = p_tenant_id and tu.status = 'active'
      and r.name = 'gym_owner'
  );
$function$;

drop policy if exists "Users can view their tenant branches" on public.branches;
drop policy if exists "Users can create branches for their tenant" on public.branches;
drop policy if exists "Users can update their tenant branches" on public.branches;
drop policy if exists branches_select_staff_scope on public.branches;
drop policy if exists branches_insert_owner on public.branches;
drop policy if exists branches_update_owner on public.branches;

create policy branches_select_staff_scope
on public.branches for select to authenticated
using (public.can_manage_gym_branch(tenant_id, id));
create policy branches_insert_owner
on public.branches for insert to authenticated
with check (public.is_gym_owner_for_tenant(tenant_id));
create policy branches_update_owner
on public.branches for update to authenticated
using (public.is_gym_owner_for_tenant(tenant_id))
with check (public.is_gym_owner_for_tenant(tenant_id));

drop policy if exists "Users can view tenant memberships" on public.tenant_users;
drop policy if exists tenant_users_owner_or_self_select on public.tenant_users;
create policy tenant_users_owner_or_self_select
on public.tenant_users for select to authenticated
using (
  public.is_gym_owner_for_tenant(tenant_id)
  or user_id = (select u.id from public.users u where u.auth_user_id = auth.uid())
);
revoke all privileges on table public.tenant_users
  from public, anon, authenticated, service_role;
grant select on table public.tenant_users to authenticated;

alter table public.attendance_records enable row level security;
create policy attendance_records_select_branch
on public.attendance_records for select to authenticated
using (public.can_manage_gym_branch(tenant_id, branch_id));
revoke all privileges on table public.attendance_records
  from public, anon, authenticated, service_role;
grant select on table public.attendance_records to authenticated;

alter table public.attendance_override_audit enable row level security;
create policy attendance_override_audit_select_branch
on public.attendance_override_audit for select to authenticated
using (public.can_manage_gym_branch(tenant_id, branch_id));
revoke all privileges on table public.attendance_override_audit
  from public, anon, authenticated, service_role;
grant select on table public.attendance_override_audit to authenticated;

alter table public.attendance_permission_events enable row level security;
create policy attendance_permission_events_owner_select
on public.attendance_permission_events for select to authenticated
using (public.is_gym_owner_for_tenant(tenant_id));
revoke all privileges on table public.attendance_permission_events
  from public, anon, authenticated, service_role;
grant select on table public.attendance_permission_events to authenticated;

create or replace function public.set_attendance_override_permission(
  p_tenant_user_id uuid, p_enabled boolean
)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_tenant_id uuid;
  v_target_user_id uuid;
  v_actor_id uuid;
  v_role_name varchar(50);
  v_old_value boolean;
begin
  select u.id into v_actor_id from public.users u
  where u.auth_user_id = auth.uid() and u.status = 'active';
  if v_actor_id is null then
    raise exception 'An active staff profile is required.';
  end if;

  select tu.tenant_id, tu.user_id, tu.can_override_expired_attendance, r.name
    into v_tenant_id, v_target_user_id, v_old_value, v_role_name
  from public.tenant_users tu
  join public.roles r on r.id = tu.role_id
  where tu.id = p_tenant_user_id and tu.status = 'active'
  for update of tu;
  if not found then
    raise exception 'Active staff membership not found.';
  end if;
  if not public.is_gym_owner_for_tenant(v_tenant_id) then
    raise exception 'Only a gym owner can change this permission.';
  end if;
  if v_role_name <> 'receptionist' then
    raise exception 'This permission can only be assigned to receptionists.';
  end if;

  if v_old_value is distinct from p_enabled then
    update public.tenant_users
    set can_override_expired_attendance = p_enabled
    where id = p_tenant_user_id;
    insert into public.attendance_permission_events (
      tenant_id, tenant_user_id, target_user_id, changed_by, permission_enabled
    ) values (v_tenant_id, p_tenant_user_id, v_target_user_id, v_actor_id, p_enabled);
  end if;
end;
$function$;

create or replace function public.check_in_member(
  p_member_id uuid,
  p_override_expired boolean default false,
  p_override_reason text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor_id uuid;
  v_tenant_id uuid;
  v_branch_id uuid;
  v_subscription_id uuid;
  v_expired_subscription_id uuid;
  v_attendance_id uuid := pg_catalog.gen_random_uuid();
  v_today date := (pg_catalog.clock_timestamp() at time zone 'Asia/Kolkata')::date;
  v_reason text := nullif(pg_catalog.btrim(p_override_reason), '');
begin
  select u.id into v_actor_id from public.users u
  where u.auth_user_id = auth.uid() and u.status = 'active';
  if v_actor_id is null then
    raise exception 'An active staff profile is required.';
  end if;

  select m.tenant_id, m.branch_id into v_tenant_id, v_branch_id
  from public.members m
  where m.id = p_member_id and m.status = 'active'
  for update;
  if not found or not public.can_manage_gym_branch(v_tenant_id, v_branch_id) then
    raise exception 'You do not have access to check in this member.';
  end if;

  -- The locked member row serializes arrivals; the partial unique index is the final guard.
  if exists (
    select 1 from public.attendance_records ar
    where ar.tenant_id = v_tenant_id and ar.member_id = p_member_id
      and ar.checked_out_at is null
  ) then
    raise exception 'This member is already checked in.';
  end if;

  select s.id into v_subscription_id
  from public.member_subscriptions s
  where s.tenant_id = v_tenant_id and s.member_id = p_member_id
    and s.status = 'active' and s.start_date <= v_today and s.end_date >= v_today
  order by s.end_date desc, s.created_at desc limit 1;

  if v_subscription_id is not null then
    if p_override_expired or v_reason is not null then
      raise exception 'An override is only valid when the member has no active subscription.';
    end if;
  else
    select s.id into v_expired_subscription_id
    from public.member_subscriptions s
    where s.tenant_id = v_tenant_id and s.member_id = p_member_id
      and s.start_date <= v_today
      and (s.status = 'expired' or (s.status = 'active' and s.end_date < v_today))
    order by s.end_date desc, s.created_at desc limit 1;
    if v_expired_subscription_id is null then
      raise exception 'The member has no active subscription.';
    end if;
    if not p_override_expired then
      raise exception 'The member subscription has expired. An authorized override is required.';
    end if;
    if v_reason is null or pg_catalog.length(v_reason) < 3 or pg_catalog.length(v_reason) > 500 then
      raise exception 'An override reason between 3 and 500 characters is required.';
    end if;
    if not public.can_override_expired_attendance(v_tenant_id, v_branch_id) then
      raise exception 'You do not have permission to override an expired subscription.';
    end if;
    v_subscription_id := v_expired_subscription_id;
  end if;

  insert into public.attendance_records (
    id, tenant_id, branch_id, member_id, subscription_id,
    checked_in_by, override_used, override_reason, checkin_source
  ) values (
    v_attendance_id, v_tenant_id, v_branch_id, p_member_id, v_subscription_id,
    v_actor_id, p_override_expired,
    case when p_override_expired then v_reason else null end,
    'manual'
  );

  if p_override_expired then
    insert into public.attendance_override_audit (
      tenant_id, branch_id, attendance_id, member_id,
      subscription_id, staff_user_id, reason
    ) values (
      v_tenant_id, v_branch_id, v_attendance_id, p_member_id,
      v_subscription_id, v_actor_id, v_reason
    );
  end if;
  return v_attendance_id;
exception
  when unique_violation then
    raise exception 'This member is already checked in.' using errcode = '23505';
end;
$function$;

create or replace function public.check_out_attendance(p_attendance_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_tenant_id uuid;
  v_branch_id uuid;
  v_checked_out_at timestamptz;
  v_actor_id uuid;
begin
  select u.id into v_actor_id from public.users u
  where u.auth_user_id = auth.uid() and u.status = 'active';
  if v_actor_id is null then
    raise exception 'An active staff profile is required.';
  end if;

  select ar.tenant_id, ar.branch_id, ar.checked_out_at
    into v_tenant_id, v_branch_id, v_checked_out_at
  from public.attendance_records ar
  where ar.id = p_attendance_id
  for update;
  if not found then
    raise exception 'Attendance record not found.';
  end if;
  if not public.can_manage_gym_branch(v_tenant_id, v_branch_id) then
    raise exception 'You do not have access to check out this member.';
  end if;
  if v_checked_out_at is not null then
    raise exception 'This member has already checked out.';
  end if;

  update public.attendance_records
  set checked_out_at = pg_catalog.clock_timestamp(), checked_out_by = v_actor_id
  where id = p_attendance_id;
end;
$function$;

create or replace function public.can_override_expired_attendance(
  p_tenant_id uuid, p_branch_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1 from public.users u
    join public.tenant_users tu on tu.user_id = u.id
    join public.roles r on r.id = tu.role_id
    join public.branches b on b.tenant_id = p_tenant_id and b.id = p_branch_id
    where u.auth_user_id = auth.uid() and u.status = 'active'
      and tu.tenant_id = p_tenant_id and tu.status = 'active'
      and (
        r.name = 'gym_owner'
        or (r.name = 'receptionist'
          and tu.branch_id = p_branch_id
          and tu.can_override_expired_attendance)
      )
  );
$function$;

create or replace function public.get_attendance_override_staff(p_tenant_id uuid)
returns table (
  tenant_user_id uuid, user_id uuid, full_name varchar, email varchar,
  branch_id uuid, branch_name varchar, permission_enabled boolean
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not public.is_gym_owner_for_tenant(p_tenant_id) then
    raise exception 'Only a gym owner can view attendance override permissions.';
  end if;
  return query
  select tu.id, u.id, u.full_name, u.email, tu.branch_id, b.name,
         tu.can_override_expired_attendance
  from public.tenant_users tu
  join public.users u on u.id = tu.user_id
  join public.roles r on r.id = tu.role_id
  left join public.branches b on b.id = tu.branch_id
  where tu.tenant_id = p_tenant_id and tu.status = 'active'
    and u.status = 'active' and r.name = 'receptionist'
  order by b.name nulls last, u.full_name;
end;
$function$;

revoke all on function public.is_gym_owner_for_tenant(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.is_gym_owner_for_tenant(uuid) to authenticated;

revoke all on function public.can_override_expired_attendance(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.can_override_expired_attendance(uuid, uuid) to authenticated;

revoke all on function public.get_attendance_override_staff(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_attendance_override_staff(uuid) to authenticated;

revoke all on function public.set_attendance_override_permission(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_attendance_override_permission(uuid, boolean) to authenticated;

revoke all on function public.check_in_member(uuid, boolean, text)
  from public, anon, authenticated, service_role;
grant execute on function public.check_in_member(uuid, boolean, text) to authenticated;

revoke all on function public.check_out_attendance(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.check_out_attendance(uuid) to authenticated;

commit;
