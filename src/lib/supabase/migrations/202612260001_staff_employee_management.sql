begin;

-- Staff profiles extend tenant membership without duplicating Auth identities.
alter table public.tenant_users
  drop constraint if exists tenant_users_status_check,
  add constraint tenant_users_status_check
    check (status in ('active', 'inactive', 'suspended')),
  add constraint tenant_users_tenant_id_id_unique unique (tenant_id, id);

insert into public.roles (name, description)
values
  ('manager', 'Gym manager'),
  ('trainer', 'Gym trainer')
on conflict (name) do nothing;

create table public.staff_profiles (
  tenant_id uuid not null,
  tenant_user_id uuid not null,
  employee_code varchar(40) not null,
  address text,
  joined_on date not null default (now() at time zone 'Asia/Kolkata')::date,
  emergency_contact_name varchar(150),
  emergency_contact_phone varchar(20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, tenant_user_id),
  unique (tenant_id, employee_code),
  foreign key (tenant_id, tenant_user_id)
    references public.tenant_users (tenant_id, id) on delete restrict
);

create table public.staff_branch_assignments (
  tenant_id uuid not null,
  tenant_user_id uuid not null,
  branch_id uuid not null,
  assigned_by uuid references public.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (tenant_id, tenant_user_id, branch_id),
  foreign key (tenant_id, tenant_user_id)
    references public.tenant_users (tenant_id, id) on delete restrict,
  foreign key (tenant_id, branch_id)
    references public.branches (tenant_id, id) on delete cascade
);
create index staff_branch_assignments_branch_idx
  on public.staff_branch_assignments (tenant_id, branch_id, tenant_user_id);

insert into public.staff_branch_assignments (tenant_id, tenant_user_id, branch_id)
select tu.tenant_id, tu.id, tu.branch_id
from public.tenant_users tu
join public.roles r on r.id = tu.role_id
where tu.branch_id is not null and r.name in ('manager', 'receptionist', 'trainer')
on conflict do nothing;

insert into public.staff_profiles (tenant_id, tenant_user_id, employee_code, joined_on)
select tu.tenant_id, tu.id,
  'EMP-' || pg_catalog.left(pg_catalog.replace(tu.id::text, '-', ''), 12),
  (tu.created_at at time zone 'Asia/Kolkata')::date
from public.tenant_users tu
join public.roles r on r.id = tu.role_id
where r.name in ('manager', 'receptionist', 'trainer')
on conflict (tenant_id, tenant_user_id) do nothing;

create table public.staff_permission_definitions (
  permission_key varchar(80) primary key,
  module_name varchar(50) not null,
  label varchar(100) not null,
  description text not null
);

insert into public.staff_permission_definitions
  (permission_key, module_name, label, description)
values
  ('staff.read', 'staff', 'View staff', 'View staff directory and profiles.'),
  ('staff.manage', 'staff', 'Manage staff', 'Invite and update staff memberships.'),
  ('plans.read', 'membership plans', 'View membership plans', 'View membership plan details.'),
  ('plans.write', 'membership plans', 'Manage membership plans', 'Create and update membership plans.'),
  ('members.read', 'members', 'View members', 'View member records.'),
  ('members.write', 'members', 'Manage members', 'Create and update member records.'),
  ('subscriptions.read', 'subscriptions', 'View subscriptions', 'View membership subscriptions.'),
  ('subscriptions.create', 'subscriptions', 'Create subscriptions', 'Create paid subscriptions and renewals.'),
  ('payments.read', 'payments', 'View payments', 'View payment records and receipts.'),
  ('payments.create', 'payments', 'Create payments', 'Create pending payment records for subscriptions.'),
  ('payments.confirm', 'payments', 'Confirm payments', 'Confirm received cash or UPI payments.'),
  ('attendance.read', 'attendance', 'View attendance', 'View attendance records and reports.'),
  ('attendance.check_in', 'attendance', 'Check in members', 'Record member arrival and departure.'),
  ('attendance.override_expired', 'attendance', 'Override expired membership', 'Allow check-in with an expired subscription after recording a reason.')
on conflict (permission_key) do update set
  module_name = excluded.module_name,
  label = excluded.label,
  description = excluded.description;

create table public.staff_role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_key varchar(80) not null
    references public.staff_permission_definitions(permission_key) on delete cascade,
  primary key (role_id, permission_key)
);

insert into public.staff_role_permissions (role_id, permission_key)
select r.id, p.permission_key
from public.roles r
cross join public.staff_permission_definitions p
where r.name = 'gym_owner'
on conflict do nothing;

insert into public.staff_role_permissions (role_id, permission_key)
select r.id, p.permission_key
from public.roles r
join public.staff_permission_definitions p on p.permission_key in (
  'staff.read', 'staff.manage', 'plans.read', 'plans.write', 'members.read', 'members.write',
  'subscriptions.read', 'subscriptions.create', 'payments.read',
  'payments.create', 'payments.confirm', 'attendance.read', 'attendance.check_in'
)
where r.name = 'manager'
on conflict do nothing;

insert into public.staff_role_permissions (role_id, permission_key)
select r.id, p.permission_key
from public.roles r
join public.staff_permission_definitions p on p.permission_key in (
  'members.read', 'members.write', 'plans.read', 'subscriptions.read',
  'subscriptions.create', 'payments.read', 'payments.confirm',
  'payments.create', 'attendance.read', 'attendance.check_in'
)
where r.name = 'receptionist'
on conflict do nothing;

insert into public.staff_role_permissions (role_id, permission_key)
select r.id, p.permission_key
from public.roles r
join public.staff_permission_definitions p on p.permission_key in (
  'members.read', 'subscriptions.read', 'attendance.read'
)
where r.name = 'trainer'
on conflict do nothing;

create table public.staff_permission_overrides (
  tenant_id uuid not null,
  tenant_user_id uuid not null,
  permission_key varchar(80) not null
    references public.staff_permission_definitions(permission_key) on delete restrict,
  is_granted boolean not null,
  changed_by uuid references public.users(id) on delete restrict,
  changed_at timestamptz not null default now(),
  primary key (tenant_id, tenant_user_id, permission_key),
  foreign key (tenant_id, tenant_user_id)
    references public.tenant_users (tenant_id, id) on delete restrict
);

-- Preserve attendance override grants already stored by the attendance migration.
insert into public.staff_permission_overrides (
  tenant_id, tenant_user_id, permission_key, is_granted, changed_by
)
select tu.tenant_id, tu.id, 'attendance.override_expired', true,
  (
    select owner_user.user_id
    from public.tenant_users owner_user
    join public.roles owner_role on owner_role.id = owner_user.role_id
    where owner_user.tenant_id = tu.tenant_id
      and owner_user.status = 'active'
      and owner_role.name = 'gym_owner'
    order by owner_user.created_at
    limit 1
  )
from public.tenant_users tu
where tu.can_override_expired_attendance
on conflict do nothing;

create table public.staff_permission_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id uuid not null,
  tenant_user_id uuid not null,
  permission_key varchar(80) not null,
  is_granted boolean not null,
  changed_by uuid not null references public.users(id) on delete restrict,
  occurred_at timestamptz not null default now(),
  foreign key (tenant_id, tenant_user_id)
    references public.tenant_users (tenant_id, id) on delete restrict,
  foreign key (permission_key)
    references public.staff_permission_definitions(permission_key) on delete restrict
);
create index staff_permission_events_tenant_time_idx
  on public.staff_permission_events (tenant_id, occurred_at desc);

create table public.staff_activity_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  actor_user_id uuid not null references public.users(id) on delete restrict,
  target_user_id uuid references public.users(id) on delete restrict,
  event_type varchar(40) not null check (event_type in (
    'invited', 'invitation_accepted', 'profile_updated', 'role_changed',
    'status_changed', 'branch_assignment_changed', 'permission_changed'
  )),
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create index staff_activity_events_tenant_time_idx
  on public.staff_activity_events (tenant_id, occurred_at desc);

create table public.staff_invitations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  invite_token uuid not null unique default pg_catalog.gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  email varchar(255) not null,
  full_name varchar(150) not null,
  phone varchar(20),
  role_id uuid not null references public.roles(id) on delete restrict,
  branch_ids uuid[] not null,
  employee_code varchar(40) not null,
  address text,
  joined_on date not null,
  invited_by uuid not null references public.users(id) on delete restrict,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, employee_code),
  check (pg_catalog.cardinality(branch_ids) > 0)
);
create unique index staff_invitations_pending_email_uidx
  on public.staff_invitations (tenant_id, email)
  where accepted_at is null and cancelled_at is null;

create or replace function public.has_staff_permission(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_permission_key text
)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1
    from public.users u
    join public.tenant_users tu on tu.user_id = u.id
    join public.roles r on r.id = tu.role_id
    join public.staff_role_permissions rp
      on rp.role_id = r.id and rp.permission_key = p_permission_key
    where u.auth_user_id = auth.uid()
      and u.status = 'active'
      and tu.tenant_id = p_tenant_id
      and tu.status = 'active'
      and (p_branch_id is null or r.name = 'gym_owner' or exists (
        select 1 from public.staff_branch_assignments sba
        where sba.tenant_id = tu.tenant_id
          and sba.tenant_user_id = tu.id
          and sba.branch_id = p_branch_id
      ))
      and coalesce((
        select spo.is_granted
        from public.staff_permission_overrides spo
        where spo.tenant_id = tu.tenant_id
          and spo.tenant_user_id = tu.id
          and spo.permission_key = p_permission_key
      ), true)
  );
$function$;

-- Keep existing RPC names for the frontend, with the old implementations private
-- behind explicit per-operation authorization checks.
alter function public.create_pending_payment(uuid, uuid, date, varchar)
  rename to create_pending_payment_staff_internal;
alter function public.confirm_payment_and_create_subscription(uuid, date, varchar)
  rename to confirm_payment_and_create_subscription_staff_internal;
alter function public.fail_pending_payment(uuid, text)
  rename to fail_pending_payment_staff_internal;
alter function public.refund_payment(uuid, text, varchar)
  rename to refund_payment_staff_internal;
alter function public.check_in_member(uuid, boolean, text)
  rename to check_in_member_staff_internal;
alter function public.check_out_attendance(uuid)
  rename to check_out_attendance_staff_internal;

revoke all on function public.create_pending_payment_staff_internal(uuid, uuid, date, varchar),
  public.confirm_payment_and_create_subscription_staff_internal(uuid, date, varchar),
  public.fail_pending_payment_staff_internal(uuid, text),
  public.refund_payment_staff_internal(uuid, text, varchar),
  public.check_in_member_staff_internal(uuid, boolean, text),
  public.check_out_attendance_staff_internal(uuid)
from public, anon, authenticated, service_role;

create or replace function public.create_pending_payment(
  p_member_id uuid, p_plan_id uuid, p_start_date date, p_payment_method varchar
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_tenant_id uuid; v_branch_id uuid;
begin
  select m.tenant_id, m.branch_id into v_tenant_id, v_branch_id
  from public.members m where m.id = p_member_id and m.status = 'active';
  if not found or not public.has_staff_permission(v_tenant_id, v_branch_id, 'subscriptions.create')
    or not public.has_staff_permission(v_tenant_id, v_branch_id, 'payments.create') then
    raise exception 'You do not have permission to create a subscription payment.';
  end if;
  return public.create_pending_payment_staff_internal(p_member_id, p_plan_id, p_start_date, p_payment_method);
end;
$function$;

create or replace function public.confirm_payment_and_create_subscription(
  p_payment_id uuid, p_start_date date, p_transaction_reference varchar default null
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_tenant_id uuid; v_branch_id uuid;
begin
  select p.tenant_id, p.branch_id into v_tenant_id, v_branch_id
  from public.payments p where p.id = p_payment_id;
  if not found or not public.has_staff_permission(v_tenant_id, v_branch_id, 'subscriptions.create')
    or not public.has_staff_permission(v_tenant_id, v_branch_id, 'payments.confirm') then
    raise exception 'You do not have permission to confirm this payment.';
  end if;
  return public.confirm_payment_and_create_subscription_staff_internal(
    p_payment_id, p_start_date, p_transaction_reference);
end;
$function$;

create or replace function public.fail_pending_payment(p_payment_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_tenant_id uuid; v_branch_id uuid;
begin
  select p.tenant_id, p.branch_id into v_tenant_id, v_branch_id
  from public.payments p where p.id = p_payment_id;
  if not found or not public.has_staff_permission(v_tenant_id, v_branch_id, 'payments.confirm') then
    raise exception 'You do not have permission to update this payment.';
  end if;
  perform public.fail_pending_payment_staff_internal(p_payment_id, p_reason);
end;
$function$;

create or replace function public.refund_payment(
  p_payment_id uuid, p_reason text, p_refund_reference varchar default null
)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_tenant_id uuid; v_branch_id uuid;
begin
  select p.tenant_id, p.branch_id into v_tenant_id, v_branch_id
  from public.payments p where p.id = p_payment_id;
  if not found or not public.is_gym_owner_for_tenant(v_tenant_id) then
    raise exception 'Only the gym owner can refund a payment.';
  end if;
  perform public.refund_payment_staff_internal(p_payment_id, p_reason, p_refund_reference);
end;
$function$;

create or replace function public.check_in_member(
  p_member_id uuid, p_override_expired boolean default false, p_override_reason text default null
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_tenant_id uuid; v_branch_id uuid;
begin
  select m.tenant_id, m.branch_id into v_tenant_id, v_branch_id
  from public.members m where m.id = p_member_id and m.status = 'active';
  if not found or not public.has_staff_permission(v_tenant_id, v_branch_id, 'attendance.check_in') then
    raise exception 'You do not have permission to check in members at this branch.';
  end if;
  return public.check_in_member_staff_internal(p_member_id, p_override_expired, p_override_reason);
end;
$function$;

create or replace function public.check_out_attendance(p_attendance_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_tenant_id uuid; v_branch_id uuid;
begin
  select ar.tenant_id, ar.branch_id into v_tenant_id, v_branch_id
  from public.attendance_records ar where ar.id = p_attendance_id;
  if not found or not public.has_staff_permission(v_tenant_id, v_branch_id, 'attendance.check_in') then
    raise exception 'You do not have permission to check out members at this branch.';
  end if;
  perform public.check_out_attendance_staff_internal(p_attendance_id);
end;
$function$;

drop policy if exists members_select_branch on public.members;
drop policy if exists members_insert_branch on public.members;
drop policy if exists members_update_branch on public.members;
create policy members_select_branch on public.members for select to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'members.read'));
create policy members_insert_branch on public.members for insert to authenticated
with check (public.has_staff_permission(tenant_id, branch_id, 'members.write'));

drop policy if exists "Users can view tenant membership plans" on public.membership_plans;
drop policy if exists "Users can create tenant membership plans" on public.membership_plans;
drop policy if exists "Users can update tenant membership plans" on public.membership_plans;
create policy membership_plans_select_staff on public.membership_plans for select to authenticated
using (public.has_staff_permission(tenant_id, null, 'plans.read'));
create policy membership_plans_insert_staff on public.membership_plans for insert to authenticated
with check (public.has_staff_permission(tenant_id, null, 'plans.write'));
create policy membership_plans_update_staff on public.membership_plans for update to authenticated
using (public.has_staff_permission(tenant_id, null, 'plans.write'))
with check (public.has_staff_permission(tenant_id, null, 'plans.write'));

create or replace function public.generate_member_code(p_tenant_id uuid)
returns varchar
language plpgsql security definer set search_path = ''
as $function$
declare v_number integer;
begin
  if not public.has_staff_permission(p_tenant_id, null, 'members.write') then
    raise exception 'You do not have permission to create member records for this gym.';
  end if;
  insert into public.member_code_counters (tenant_id, next_number)
  values (
    p_tenant_id,
    coalesce((select max(pg_catalog.substring(m.member_code, '^MEM-([0-9]+)$')::integer) + 2
      from public.members m where m.tenant_id = p_tenant_id
        and m.member_code ~ '^MEM-[0-9]+$'), 2)
  )
  on conflict (tenant_id) do update
    set next_number = public.member_code_counters.next_number + 1,
        updated_at = pg_catalog.now()
  returning next_number - 1 into v_number;
  return 'MEM-' || pg_catalog.lpad(v_number::text, 4, '0');
end;
$function$;
drop policy if exists "member_code_counters_select" on public.member_code_counters;
create policy member_code_counters_select on public.member_code_counters for select to authenticated
using (public.has_staff_permission(tenant_id, null, 'members.write'));
create policy members_update_branch on public.members for update to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'members.write'))
with check (public.has_staff_permission(tenant_id, branch_id, 'members.write'));

drop policy if exists payments_select_branch on public.payments;
create policy payments_select_branch on public.payments for select to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'payments.read'));
drop policy if exists payment_events_select_branch on public.payment_events;
create policy payment_events_select_branch on public.payment_events for select to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'payments.read'));
drop policy if exists member_subscriptions_select_branch on public.member_subscriptions;
create policy member_subscriptions_select_branch on public.member_subscriptions for select to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'subscriptions.read'));
drop policy if exists attendance_records_select_branch on public.attendance_records;
create policy attendance_records_select_branch on public.attendance_records for select to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'attendance.read'));
drop policy if exists attendance_override_audit_select_branch on public.attendance_override_audit;
create policy attendance_override_audit_select_branch on public.attendance_override_audit for select to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'attendance.read'));
drop policy if exists branches_select_staff_scope on public.branches;
create policy branches_select_staff_scope on public.branches for select to authenticated
using (
  public.has_staff_permission(tenant_id, id, 'members.read')
  or public.has_staff_permission(tenant_id, id, 'attendance.read')
);

create or replace function public.can_manage_staff(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select public.has_staff_permission(p_tenant_id, null, 'staff.manage');
$function$;

create or replace function public.can_manage_staff_member(
  p_tenant_id uuid, p_target_tenant_user_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.is_gym_owner_for_tenant(p_tenant_id)
    or exists (
      select 1 from public.staff_branch_assignments target_assignment
      where target_assignment.tenant_id = p_tenant_id
        and target_assignment.tenant_user_id = p_target_tenant_user_id
    ) and not exists (
      select 1 from public.staff_branch_assignments target_assignment
      where target_assignment.tenant_id = p_tenant_id
        and target_assignment.tenant_user_id = p_target_tenant_user_id
        and not public.has_staff_permission(p_tenant_id, target_assignment.branch_id, 'staff.manage')
    );
$function$;

create or replace function public.can_view_staff_member(
  p_tenant_id uuid, p_target_tenant_user_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.is_gym_owner_for_tenant(p_tenant_id)
    or exists (
      select 1 from public.staff_branch_assignments target_assignment
      where target_assignment.tenant_id = p_tenant_id
        and target_assignment.tenant_user_id = p_target_tenant_user_id
    ) and not exists (
      select 1 from public.staff_branch_assignments target_assignment
      where target_assignment.tenant_id = p_tenant_id
        and target_assignment.tenant_user_id = p_target_tenant_user_id
        and not public.has_staff_permission(p_tenant_id, target_assignment.branch_id, 'staff.read')
    );
$function$;

create or replace function public.can_view_staff_activity(
  p_tenant_id uuid, p_actor_user_id uuid, p_target_user_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.is_gym_owner_for_tenant(p_tenant_id)
    or exists (
      select 1
      from public.tenant_users tu
      where tu.tenant_id = p_tenant_id
        and p_target_user_id is not null
        and tu.user_id = p_target_user_id
        and public.can_view_staff_member(p_tenant_id, tu.id)
    ) or (p_target_user_id is null and exists (
      select 1
      from public.tenant_users tu
      join public.staff_branch_assignments sba
        on sba.tenant_id = tu.tenant_id and sba.tenant_user_id = tu.id
      where tu.tenant_id = p_tenant_id
        and tu.user_id = p_actor_user_id
        and public.has_staff_permission(p_tenant_id, sba.branch_id, 'staff.read')
    ));
$function$;

-- Existing branch checks now honor multiple branch assignments.
create or replace function public.can_manage_gym_branch(
  p_tenant_id uuid,
  p_branch_id uuid
)
returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1
    from public.users u
    join public.tenant_users tu on tu.user_id = u.id
    join public.roles r on r.id = tu.role_id
    join public.branches b on b.tenant_id = p_tenant_id and b.id = p_branch_id
    where u.auth_user_id = auth.uid()
      and u.status = 'active'
      and tu.tenant_id = p_tenant_id
      and tu.status = 'active'
      and (
        r.name = 'gym_owner'
        or exists (
          select 1 from public.staff_branch_assignments sba
          where sba.tenant_id = tu.tenant_id
            and sba.tenant_user_id = tu.id
            and sba.branch_id = p_branch_id
        )
      )
  );
$function$;

create or replace function public.create_staff_invitation(
  p_tenant_id uuid,
  p_email text,
  p_full_name text,
  p_phone text,
  p_role_name text,
  p_branch_ids uuid[],
  p_employee_code text,
  p_address text,
  p_joined_on date
)
returns table (invitation_id uuid, invite_token uuid)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor_id uuid;
  v_role_id uuid;
  v_invitation_id uuid;
  v_invite_token uuid;
begin
  select u.id into v_actor_id from public.users u
  where u.auth_user_id = auth.uid() and u.status = 'active';
  if v_actor_id is null or not public.can_manage_staff(p_tenant_id) then
    raise exception 'You are not authorized to invite staff for this gym.';
  end if;
  if p_role_name not in ('manager', 'receptionist', 'trainer') then
    raise exception 'Choose a valid staff role.';
  end if;
  if p_role_name = 'manager' and not public.is_gym_owner_for_tenant(p_tenant_id) then
    raise exception 'Only a gym owner can invite a manager.';
  end if;
  if p_full_name is null or pg_catalog.length(pg_catalog.btrim(p_full_name)) < 2
    or p_email is null or pg_catalog.strpos(p_email, '@') < 2 then
    raise exception 'A valid staff name and email are required.';
  end if;
  if p_employee_code is null or pg_catalog.length(pg_catalog.btrim(p_employee_code)) < 1 then
    raise exception 'Employee code is required.';
  end if;
  if p_branch_ids is null or pg_catalog.cardinality(p_branch_ids) = 0 then
    raise exception 'Assign staff to at least one branch.';
  end if;
  if exists (
    select 1 from pg_catalog.unnest(p_branch_ids) as requested(branch_id)
    left join public.branches b on b.id = requested.branch_id and b.tenant_id = p_tenant_id
    where b.id is null
      or not public.has_staff_permission(p_tenant_id, requested.branch_id, 'staff.manage')
  ) then
    raise exception 'Every assigned branch must belong to this gym.';
  end if;
  update public.staff_invitations si
  set cancelled_at = now()
  where si.tenant_id = p_tenant_id
    and si.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and si.accepted_at is null and si.cancelled_at is null
    and si.expires_at <= now();
  select r.id into v_role_id from public.roles r where r.name = p_role_name;
  insert into public.staff_invitations (
    tenant_id, email, full_name, phone, role_id, branch_ids,
    employee_code, address, joined_on, invited_by
  ) values (
    p_tenant_id, pg_catalog.lower(pg_catalog.btrim(p_email)),
    pg_catalog.btrim(p_full_name), nullif(pg_catalog.btrim(p_phone), ''),
    v_role_id, p_branch_ids, pg_catalog.btrim(p_employee_code),
    nullif(pg_catalog.btrim(p_address), ''), coalesce(p_joined_on, (now() at time zone 'Asia/Kolkata')::date), v_actor_id
  ) returning id, staff_invitations.invite_token into v_invitation_id, v_invite_token;
  insert into public.staff_activity_events (tenant_id, actor_user_id, event_type, details)
  values (p_tenant_id, v_actor_id, 'invited', pg_catalog.jsonb_build_object(
    'email', pg_catalog.lower(pg_catalog.btrim(p_email)),
    'role', p_role_name, 'branches', p_branch_ids, 'employee_code', p_employee_code));
  return query select v_invitation_id, v_invite_token;
end;
$function$;

create or replace function public.cancel_staff_invitation(p_invitation_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare v_tenant_id uuid; v_actor_id uuid; v_branch_ids uuid[];
begin
  select si.tenant_id, si.branch_ids into v_tenant_id, v_branch_ids
  from public.staff_invitations si
  where si.id = p_invitation_id and si.accepted_at is null and si.cancelled_at is null
  for update;
  select u.id into v_actor_id from public.users u
  where u.auth_user_id = auth.uid() and u.status = 'active';
  if not found or v_actor_id is null
    or not public.can_manage_staff(v_tenant_id) then
    raise exception 'You are not authorized to cancel this invitation.';
  end if;
  if exists (
    select 1 from pg_catalog.unnest(v_branch_ids) as requested(branch_id)
    where not public.has_staff_permission(v_tenant_id, requested.branch_id, 'staff.manage')
  ) then
    raise exception 'You do not manage every branch in this invitation.';
  end if;
  update public.staff_invitations set cancelled_at = now() where id = p_invitation_id;
end;
$function$;

create or replace function public.accept_staff_invitation(p_invite_token uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_invite public.staff_invitations%rowtype;
  v_auth_id uuid := auth.uid();
  v_email text;
  v_user_id uuid;
  v_tenant_user_id uuid;
  v_actor_id uuid;
begin
  if v_auth_id is null then raise exception 'Sign in to accept the staff invitation.'; end if;
  select au.email into v_email from auth.users au where au.id = v_auth_id and au.email_confirmed_at is not null;
  if v_email is null then raise exception 'Confirm your email before accepting the invitation.'; end if;
  select * into v_invite from public.staff_invitations si
  where si.invite_token = p_invite_token for update;
  if not found or v_invite.cancelled_at is not null or v_invite.accepted_at is not null
    or v_invite.expires_at <= now() or pg_catalog.lower(v_email) <> v_invite.email then
    raise exception 'This staff invitation is invalid, expired, or belongs to another email.';
  end if;
  insert into public.users (auth_user_id, full_name, email, phone)
  values (v_auth_id, v_invite.full_name, v_invite.email, v_invite.phone)
  on conflict (auth_user_id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    phone = coalesce(excluded.phone, public.users.phone)
  returning id into v_user_id;
  if exists (select 1 from public.tenant_users tu where tu.tenant_id = v_invite.tenant_id and tu.user_id = v_user_id) then
    raise exception 'This account already has a membership in this gym.';
  end if;
  insert into public.tenant_users (tenant_id, user_id, role_id, status)
  values (v_invite.tenant_id, v_user_id, v_invite.role_id, 'active')
  returning id into v_tenant_user_id;
  insert into public.staff_profiles (tenant_id, tenant_user_id, employee_code, address, joined_on)
  values (v_invite.tenant_id, v_tenant_user_id, v_invite.employee_code, v_invite.address, v_invite.joined_on);
  insert into public.staff_branch_assignments (tenant_id, tenant_user_id, branch_id, assigned_by)
  select v_invite.tenant_id, v_tenant_user_id, x.branch_id, v_invite.invited_by
  from pg_catalog.unnest(v_invite.branch_ids) as x(branch_id);
  update public.staff_invitations set accepted_at = now() where id = v_invite.id;
  insert into public.staff_activity_events (tenant_id, actor_user_id, target_user_id, event_type, details)
  values (v_invite.tenant_id, v_user_id, v_user_id, 'invitation_accepted',
    pg_catalog.jsonb_build_object('role_id', v_invite.role_id, 'branches', v_invite.branch_ids));
  return v_tenant_user_id;
end;
$function$;

create or replace function public.update_staff_membership(
  p_tenant_user_id uuid,
  p_role_name text,
  p_status text,
  p_branch_ids uuid[],
  p_full_name text,
  p_phone text,
  p_employee_code text,
  p_address text,
  p_joined_on date
)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  v_tenant_id uuid;
  v_actor_id uuid;
  v_target_user_id uuid;
  v_target_role text;
  v_role_id uuid;
begin
  select u.id into v_actor_id from public.users u where u.auth_user_id = auth.uid() and u.status = 'active';
  select tu.tenant_id, tu.user_id, r.name into v_tenant_id, v_target_user_id, v_target_role
  from public.tenant_users tu join public.roles r on r.id = tu.role_id
  where tu.id = p_tenant_user_id for update of tu;
  if not found or v_actor_id is null
    or not public.can_manage_staff_member(v_tenant_id, p_tenant_user_id) then
    raise exception 'You are not authorized to manage this staff member.';
  end if;
  if v_target_role = 'gym_owner' or v_target_user_id = v_actor_id then
    raise exception 'Owners cannot be changed here and staff cannot edit their own access.';
  end if;
  if v_target_role = 'manager' and not public.is_gym_owner_for_tenant(v_tenant_id) then
    raise exception 'Only a gym owner can manage a manager account.';
  end if;
  if p_role_name not in ('manager', 'receptionist', 'trainer')
    or p_status not in ('active', 'inactive', 'suspended') then
    raise exception 'Choose a valid staff role and status.';
  end if;
  if p_full_name is null or pg_catalog.length(pg_catalog.btrim(p_full_name)) < 2
    or p_employee_code is null or pg_catalog.length(pg_catalog.btrim(p_employee_code)) = 0 then
    raise exception 'Name and employee code are required.';
  end if;
  if p_role_name = 'manager' and not public.is_gym_owner_for_tenant(v_tenant_id) then
    raise exception 'Only a gym owner can assign the manager role.';
  end if;
  if p_branch_ids is null or pg_catalog.cardinality(p_branch_ids) = 0
    or exists (
      select 1 from pg_catalog.unnest(p_branch_ids) as requested(branch_id)
      left join public.branches b on b.id = requested.branch_id and b.tenant_id = v_tenant_id
      where b.id is null
        or not public.has_staff_permission(v_tenant_id, requested.branch_id, 'staff.manage')
    ) then
    raise exception 'Assign at least one branch from this gym.';
  end if;
  select r.id into v_role_id from public.roles r where r.name = p_role_name;
  update public.tenant_users set role_id = v_role_id, status = p_status where id = p_tenant_user_id;
  update public.users set full_name = pg_catalog.btrim(p_full_name),
    phone = nullif(pg_catalog.btrim(p_phone), '') where id = v_target_user_id;
  update public.staff_profiles set employee_code = p_employee_code,
    address = nullif(pg_catalog.btrim(p_address), ''), joined_on = p_joined_on,
    updated_at = now()
  where tenant_id = v_tenant_id and tenant_user_id = p_tenant_user_id;
  delete from public.staff_branch_assignments where tenant_id = v_tenant_id and tenant_user_id = p_tenant_user_id;
  insert into public.staff_branch_assignments (tenant_id, tenant_user_id, branch_id, assigned_by)
  select v_tenant_id, p_tenant_user_id, x.branch_id, v_actor_id
  from pg_catalog.unnest(p_branch_ids) as x(branch_id);
  insert into public.staff_activity_events (tenant_id, actor_user_id, target_user_id, event_type, details)
  values (v_tenant_id, v_actor_id, v_target_user_id, 'profile_updated',
    pg_catalog.jsonb_build_object('role', p_role_name, 'status', p_status,
      'branches', p_branch_ids, 'employee_code', p_employee_code));
end;
$function$;

create or replace function public.set_staff_permission(
  p_tenant_user_id uuid,
  p_permission_key text,
  p_is_granted boolean
)
returns void
language plpgsql security definer set search_path = ''
as $function$
declare
  v_tenant_id uuid;
  v_actor_id uuid;
  v_role_name text;
begin
  select u.id into v_actor_id from public.users u where u.auth_user_id = auth.uid() and u.status = 'active';
  select tu.tenant_id, r.name into v_tenant_id, v_role_name
  from public.tenant_users tu join public.roles r on r.id = tu.role_id
  where tu.id = p_tenant_user_id and tu.status <> 'inactive' for update of tu;
  if not found or v_actor_id is null
    or not public.can_manage_staff_member(v_tenant_id, p_tenant_user_id) then
    raise exception 'You are not authorized to change staff permissions.';
  end if;
  if v_role_name = 'gym_owner' then
    raise exception 'Owner permissions cannot be changed through staff management.';
  end if;
  if exists (
    select 1 from public.tenant_users tu
    where tu.id = p_tenant_user_id and tu.user_id = v_actor_id
  ) then
    raise exception 'Staff cannot change their own permissions.';
  end if;
  if not exists (select 1 from public.staff_permission_definitions d where d.permission_key = p_permission_key) then
    raise exception 'Unknown staff permission.';
  end if;
  if p_permission_key = 'attendance.override_expired'
    and not public.is_gym_owner_for_tenant(v_tenant_id) then
    raise exception 'Only the gym owner can grant expired membership override permission.';
  end if;
  if p_permission_key = 'staff.manage'
    and not public.is_gym_owner_for_tenant(v_tenant_id) then
    raise exception 'Only the gym owner can change staff management access.';
  end if;
  insert into public.staff_permission_overrides (
    tenant_id, tenant_user_id, permission_key, is_granted, changed_by
  ) values (v_tenant_id, p_tenant_user_id, p_permission_key, p_is_granted, v_actor_id)
  on conflict (tenant_id, tenant_user_id, permission_key) do update set
    is_granted = excluded.is_granted, changed_by = excluded.changed_by, changed_at = now();
  insert into public.staff_permission_events (
    tenant_id, tenant_user_id, permission_key, is_granted, changed_by
  ) values (v_tenant_id, p_tenant_user_id, p_permission_key, p_is_granted, v_actor_id);
  insert into public.staff_activity_events (tenant_id, actor_user_id, target_user_id, event_type, details)
  select v_tenant_id, v_actor_id, tu.user_id, 'permission_changed',
    pg_catalog.jsonb_build_object('permission', p_permission_key, 'granted', p_is_granted)
  from public.tenant_users tu where tu.id = p_tenant_user_id;
  if p_permission_key = 'attendance.override_expired' then
    update public.tenant_users set can_override_expired_attendance = p_is_granted
    where id = p_tenant_user_id;
  end if;
end;
$function$;

-- Mirror the generic permission helper into the established attendance check.
create or replace function public.can_override_expired_attendance(
  p_tenant_id uuid, p_branch_id uuid
)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select public.has_staff_permission(p_tenant_id, p_branch_id, 'attendance.override_expired')
    and exists (select 1 from public.tenant_users tu
      join public.users u on u.id = tu.user_id
      join public.roles r on r.id = tu.role_id
      where tu.tenant_id = p_tenant_id and tu.status = 'active'
        and u.auth_user_id = auth.uid() and u.status = 'active'
        and r.name in ('gym_owner', 'manager', 'receptionist', 'trainer'));
$function$;

create or replace function public.set_attendance_override_permission(
  p_tenant_user_id uuid, p_enabled boolean
)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_tenant_id uuid;
begin
  select tu.tenant_id into v_tenant_id
  from public.tenant_users tu
  where tu.id = p_tenant_user_id and tu.status = 'active';
  if not found or not public.is_gym_owner_for_tenant(v_tenant_id) then
    raise exception 'Only a gym owner can change attendance override permission.';
  end if;
  perform public.set_staff_permission(
    p_tenant_user_id, 'attendance.override_expired', p_enabled
  );
end;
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
         public.has_staff_permission(p_tenant_id, null, 'attendance.override_expired')
           and coalesce((select spo.is_granted from public.staff_permission_overrides spo
             where spo.tenant_id = tu.tenant_id and spo.tenant_user_id = tu.id
               and spo.permission_key = 'attendance.override_expired'), false)
  from public.tenant_users tu
  join public.users u on u.id = tu.user_id
  join public.roles r on r.id = tu.role_id
  left join public.branches b on b.id = tu.branch_id
  where tu.tenant_id = p_tenant_id and tu.status = 'active'
    and u.status = 'active' and r.name in ('manager', 'receptionist', 'trainer')
  order by b.name nulls last, u.full_name;
end;
$function$;

create or replace function public.list_staff(p_tenant_id uuid)
returns table (
  tenant_user_id uuid, user_id uuid, full_name varchar, email varchar, phone varchar,
  role_name varchar, status varchar, employee_code varchar, address text,
  joined_on date, branch_ids uuid[], can_override_expired_attendance boolean,
  default_permissions jsonb, permission_overrides jsonb
)
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not public.has_staff_permission(p_tenant_id, null, 'staff.read') then
    raise exception 'You are not authorized to view staff.';
  end if;
  return query
  select tu.id, u.id, u.full_name, u.email, u.phone, r.name, tu.status,
    sp.employee_code, sp.address, sp.joined_on,
    coalesce(array_agg(distinct sba.branch_id) filter (where sba.branch_id is not null), '{}'::uuid[]),
    tu.can_override_expired_attendance,
    coalesce((select pg_catalog.jsonb_object_agg(rp.permission_key, true)
      from public.staff_role_permissions rp where rp.role_id = tu.role_id), '{}'::jsonb),
    coalesce((select pg_catalog.jsonb_object_agg(o.permission_key, o.is_granted)
      from public.staff_permission_overrides o
      where o.tenant_id = tu.tenant_id and o.tenant_user_id = tu.id), '{}'::jsonb)
  from public.tenant_users tu
  join public.users u on u.id = tu.user_id
  join public.roles r on r.id = tu.role_id
  left join public.staff_profiles sp on sp.tenant_id = tu.tenant_id and sp.tenant_user_id = tu.id
  left join public.staff_branch_assignments sba on sba.tenant_id = tu.tenant_id and sba.tenant_user_id = tu.id
  where tu.tenant_id = p_tenant_id and r.name in ('gym_owner', 'manager', 'receptionist', 'trainer')
    and public.can_view_staff_member(p_tenant_id, tu.id)
  group by tu.id, u.id, r.name, sp.employee_code, sp.address, sp.joined_on;
end;
$function$;

-- Read policies; all writes go through checked SECURITY DEFINER functions.
alter table public.staff_profiles enable row level security;
alter table public.staff_branch_assignments enable row level security;
alter table public.staff_permission_definitions enable row level security;
alter table public.staff_role_permissions enable row level security;
alter table public.staff_permission_overrides enable row level security;
alter table public.staff_permission_events enable row level security;
alter table public.staff_activity_events enable row level security;
alter table public.staff_invitations enable row level security;

create policy staff_profiles_read
on public.staff_profiles for select to authenticated
using (public.can_view_staff_member(tenant_id, tenant_user_id));
create policy staff_branch_assignments_read
on public.staff_branch_assignments for select to authenticated
using (public.has_staff_permission(tenant_id, branch_id, 'staff.read'));
create policy staff_permission_definitions_read
on public.staff_permission_definitions for select to authenticated using (true);
create policy staff_permission_overrides_read
on public.staff_permission_overrides for select to authenticated
using (public.can_view_staff_member(tenant_id, tenant_user_id));
create policy staff_permission_events_read
on public.staff_permission_events for select to authenticated
using (public.can_view_staff_member(tenant_id, tenant_user_id));
create policy staff_activity_events_read
on public.staff_activity_events for select to authenticated
using (public.can_view_staff_activity(tenant_id, actor_user_id, target_user_id));

revoke all privileges on table public.staff_profiles, public.staff_branch_assignments,
  public.staff_permission_definitions, public.staff_role_permissions,
  public.staff_permission_overrides, public.staff_permission_events, public.staff_activity_events,
  public.staff_invitations from public, anon, authenticated, service_role;
grant select on public.staff_profiles, public.staff_branch_assignments,
  public.staff_permission_definitions, public.staff_permission_overrides,
  public.staff_permission_events, public.staff_activity_events to authenticated;

revoke all on function public.has_staff_permission(uuid, uuid, text),
  public.can_manage_staff(uuid), public.create_staff_invitation(uuid, text, text, text, text, uuid[], text, text, date),
  public.can_manage_staff_member(uuid, uuid),
  public.can_view_staff_member(uuid, uuid),
  public.can_view_staff_activity(uuid, uuid, uuid),
  public.cancel_staff_invitation(uuid),
  public.accept_staff_invitation(uuid), public.update_staff_membership(uuid, text, text, uuid[], text, text, text, text, date),
  public.set_staff_permission(uuid, text, boolean), public.list_staff(uuid)
from public, anon, authenticated, service_role;
revoke all on function public.create_pending_payment(uuid, uuid, date, varchar),
  public.confirm_payment_and_create_subscription(uuid, date, varchar),
  public.fail_pending_payment(uuid, text), public.refund_payment(uuid, text, varchar),
  public.check_in_member(uuid, boolean, text), public.check_out_attendance(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.has_staff_permission(uuid, uuid, text),
  public.can_manage_staff(uuid), public.create_staff_invitation(uuid, text, text, text, text, uuid[], text, text, date),
  public.can_manage_staff_member(uuid, uuid),
  public.can_view_staff_member(uuid, uuid),
  public.can_view_staff_activity(uuid, uuid, uuid),
  public.cancel_staff_invitation(uuid),
  public.accept_staff_invitation(uuid), public.update_staff_membership(uuid, text, text, uuid[], text, text, text, text, date),
  public.set_staff_permission(uuid, text, boolean), public.list_staff(uuid)
to authenticated;
grant execute on function public.create_pending_payment(uuid, uuid, date, varchar),
  public.confirm_payment_and_create_subscription(uuid, date, varchar),
  public.fail_pending_payment(uuid, text), public.refund_payment(uuid, text, varchar),
  public.check_in_member(uuid, boolean, text), public.check_out_attendance(uuid)
to authenticated;
revoke all on function public.set_attendance_override_permission(uuid, boolean),
  public.get_attendance_override_staff(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.set_attendance_override_permission(uuid, boolean),
  public.get_attendance_override_staff(uuid) to authenticated;
revoke all on function public.generate_member_code(uuid) from public, anon, service_role;
grant execute on function public.generate_member_code(uuid) to authenticated;

commit;
