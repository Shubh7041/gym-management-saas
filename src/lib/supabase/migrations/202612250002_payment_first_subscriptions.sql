begin;

-- Extend the existing payments table without replacing its historical rows.
alter table public.payments
  add column branch_id uuid,
  add column plan_id uuid,
  add column plan_name_snapshot varchar(100),
  add column plan_duration_days integer,
  add column subscription_start_date date,
  add column receipt_number varchar(50),
  add column created_by uuid,
  add column confirmed_by uuid,
  add column confirmed_at timestamptz,
  add column failed_by uuid,
  add column failed_at timestamptz,
  add column refunded_by uuid,
  add column refunded_at timestamptz,
  add column refund_reason text,
  add column refund_reference varchar(100);

update public.payments p
set branch_id = m.branch_id
from public.members m
where m.id = p.member_id
  and m.tenant_id = p.tenant_id;

update public.payments p
set
  plan_id = s.plan_id,
  plan_name_snapshot = mp.name,
  plan_duration_days = mp.duration_days,
  subscription_start_date = s.start_date
from public.member_subscriptions s
join public.membership_plans mp on mp.id = s.plan_id
where p.subscription_id = s.id
  and p.tenant_id = s.tenant_id;

update public.payments
set receipt_number = 'LEGACY-' || pg_catalog.replace(id::text, '-', '')
where receipt_number is null;

alter table public.payments
  alter column branch_id set not null,
  alter column receipt_number set not null,
  alter column status set default 'pending',
  add constraint payments_plan_duration_positive
    check (plan_duration_days is null or plan_duration_days > 0),
  add constraint payments_tenant_branch_fk
    foreign key (tenant_id, branch_id)
    references public.branches (tenant_id, id)
    on delete restrict,
  add constraint payments_tenant_plan_fk
    foreign key (tenant_id, plan_id)
    references public.membership_plans (tenant_id, id)
    on delete restrict,
  add constraint payments_created_by_fk
    foreign key (created_by) references public.users(id) on delete set null,
  add constraint payments_confirmed_by_fk
    foreign key (confirmed_by) references public.users(id) on delete set null,
  add constraint payments_failed_by_fk
    foreign key (failed_by) references public.users(id) on delete set null,
  add constraint payments_refunded_by_fk
    foreign key (refunded_by) references public.users(id) on delete set null,
  add constraint payments_tenant_id_id_unique unique (tenant_id, id);

create unique index payments_receipt_number_uidx
  on public.payments (receipt_number);

create index payments_tenant_branch_created_idx
  on public.payments (tenant_id, branch_id, created_at desc);

create index payments_member_created_idx
  on public.payments (member_id, created_at desc);

create index payments_subscription_idx
  on public.payments (subscription_id)
  where subscription_id is not null;

-- Retain the branch where each subscription was purchased, even if a member
-- is moved to a different branch later.
alter table public.member_subscriptions
  add column branch_id uuid;

update public.member_subscriptions s
set branch_id = m.branch_id
from public.members m
where m.id = s.member_id
  and m.tenant_id = s.tenant_id;

alter table public.member_subscriptions
  alter column branch_id set not null,
  add constraint member_subscriptions_tenant_branch_fk
    foreign key (tenant_id, branch_id)
    references public.branches (tenant_id, id)
    on delete restrict;

create index member_subscriptions_tenant_branch_idx
  on public.member_subscriptions (tenant_id, branch_id, created_at desc);

create table public.payment_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  tenant_id uuid not null,
  branch_id uuid not null,
  payment_id uuid not null,
  event_type varchar(30) not null
    check (event_type in (
      'legacy_import',
      'pending_created',
      'completed',
      'failed',
      'refunded',
      'subscription_created'
    )),
  from_status varchar(20),
  to_status varchar(20),
  actor_user_id uuid references public.users(id) on delete set null,
  details text,
  occurred_at timestamptz not null default now(),
  foreign key (tenant_id, branch_id)
    references public.branches (tenant_id, id)
    on delete restrict,
  foreign key (tenant_id, payment_id)
    references public.payments (tenant_id, id)
    on delete restrict
);

insert into public.payment_events (
  tenant_id,
  branch_id,
  payment_id,
  event_type,
  to_status,
  occurred_at,
  details
)
select
  tenant_id,
  branch_id,
  id,
  'legacy_import',
  status,
  created_at,
  'Imported from the existing payments table.'
from public.payments;

create index payment_events_payment_occurred_idx
  on public.payment_events (payment_id, occurred_at desc);

create index payment_events_tenant_branch_occurred_idx
  on public.payment_events (tenant_id, branch_id, occurred_at desc);

create or replace function public.can_manage_gym_branch(
  p_tenant_id uuid,
  p_branch_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.users u
    join public.tenant_users tu on tu.user_id = u.id
    join public.roles r on r.id = tu.role_id
    join public.branches b
      on b.tenant_id = p_tenant_id
     and b.id = p_branch_id
    where u.auth_user_id = auth.uid()
      and u.status = 'active'
      and tu.tenant_id = p_tenant_id
      and tu.status = 'active'
      and (
        r.name = 'gym_owner'
        or (r.name = 'receptionist' and tu.branch_id = p_branch_id)
      )
  );
$function$;

create or replace function public.create_pending_payment(
  p_member_id uuid,
  p_plan_id uuid,
  p_start_date date,
  p_payment_method varchar
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid;
  v_tenant_id uuid;
  v_branch_id uuid;
  v_plan_name text;
  v_amount numeric(12, 2);
  v_duration_days integer;
  v_payment_id uuid := pg_catalog.gen_random_uuid();
  v_receipt_number varchar(50);
begin
  if p_payment_method is null or p_payment_method not in ('cash', 'upi') then
    raise exception 'Payment method must be cash or upi.';
  end if;

  if p_start_date is null or p_start_date <
    (pg_catalog.clock_timestamp() at time zone 'Asia/Kolkata')::date then
    raise exception 'Subscription start date cannot be before today.';
  end if;

  select u.id into v_actor_id
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.status = 'active';

  if v_actor_id is null then
    raise exception 'An active staff profile is required.';
  end if;

  select m.tenant_id, m.branch_id
    into v_tenant_id, v_branch_id
  from public.members m
  where m.id = p_member_id
    and m.status = 'active';

  if not found or not public.can_manage_gym_branch(v_tenant_id, v_branch_id) then
    raise exception 'You do not have access to this member.';
  end if;

  select mp.name, mp.price, mp.duration_days
    into v_plan_name, v_amount, v_duration_days
  from public.membership_plans mp
  where mp.id = p_plan_id
    and mp.tenant_id = v_tenant_id
    and mp.status = 'active'
  for share;

  if not found then
    raise exception 'The selected plan is not active for this gym.';
  end if;

  if v_amount <= 0 then
    raise exception 'A zero-price plan does not require a payment and cannot use this workflow.';
  end if;

  v_receipt_number := 'PAY-'
    || pg_catalog.to_char(
      pg_catalog.clock_timestamp() at time zone 'Asia/Kolkata',
      'YYYYMMDD'
    )
    || '-'
    || pg_catalog.substr(
      pg_catalog.replace(v_payment_id::text, '-', ''),
      1,
      12
    );

  insert into public.payments (
    id,
    tenant_id,
    branch_id,
    member_id,
    plan_id,
    plan_name_snapshot,
    plan_duration_days,
    subscription_start_date,
    receipt_number,
    amount,
    payment_method,
    status,
    created_by
  ) values (
    v_payment_id,
    v_tenant_id,
    v_branch_id,
    p_member_id,
    p_plan_id,
    v_plan_name,
    v_duration_days,
    p_start_date,
    v_receipt_number,
    v_amount,
    p_payment_method,
    'pending',
    v_actor_id
  );

  insert into public.payment_events (
    tenant_id, branch_id, payment_id, event_type, to_status, actor_user_id, details
  ) values (
    v_tenant_id, v_branch_id, v_payment_id, 'pending_created', 'pending', v_actor_id,
    'Pending payment created for plan ' || v_plan_name || '.'
  );

  return v_payment_id;
end;
$function$;

create or replace function public.confirm_payment_and_create_subscription(
  p_payment_id uuid,
  p_start_date date,
  p_transaction_reference varchar default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid;
  v_tenant_id uuid;
  v_branch_id uuid;
  v_member_id uuid;
  v_plan_id uuid;
  v_duration_days integer;
  v_start_date date;
  v_amount numeric(12, 2);
  v_method varchar(30);
  v_status varchar(20);
  v_linked_subscription_id uuid;
  v_end_date date;
  v_subscription_id uuid := pg_catalog.gen_random_uuid();
begin
  select
    p.tenant_id,
    p.branch_id,
    p.member_id,
    p.plan_id,
    p.plan_duration_days,
    p.amount,
    p.payment_method,
    p.status,
    p.subscription_id
  into
    v_tenant_id,
    v_branch_id,
    v_member_id,
    v_plan_id,
    v_duration_days,
    v_amount,
    v_method,
    v_status,
    v_linked_subscription_id
  from public.payments p
  where p.id = p_payment_id
  for update;

  if not found then
    raise exception 'Payment not found.';
  end if;

  if v_status <> 'pending' or v_linked_subscription_id is not null then
    raise exception 'Only an unused pending payment can be confirmed.';
  end if;

  if v_plan_id is null or v_duration_days is null then
    raise exception 'Payment is missing its plan details.';
  end if;

  if v_method = 'upi' and nullif(pg_catalog.btrim(p_transaction_reference), '') is null then
    raise exception 'Enter the UPI transaction reference after verifying receipt.';
  end if;

  select u.id into v_actor_id
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.status = 'active';

  if v_actor_id is null
    or not public.can_manage_gym_branch(v_tenant_id, v_branch_id) then
    raise exception 'You are not authorized to confirm this payment.';
  end if;

  perform 1
  from public.members m
  where m.id = v_member_id
    and m.tenant_id = v_tenant_id
    and m.branch_id = v_branch_id
    and m.status = 'active'
  for update;

  if not found then
    raise exception 'The member is no longer active at the payment branch.';
  end if;

  v_start_date := p_start_date;
  if v_start_date is null or v_start_date <
    (pg_catalog.clock_timestamp() at time zone 'Asia/Kolkata')::date then
    raise exception 'Subscription start date cannot be before today.';
  end if;

  v_end_date := v_start_date + v_duration_days - 1;

  if exists (
    select 1
    from public.member_subscriptions s
    where s.member_id = v_member_id
      and s.tenant_id = v_tenant_id
      and s.status = 'active'
      and s.start_date <= v_end_date
      and s.end_date >= v_start_date
  ) then
    raise exception 'This member already has an active subscription during those dates.';
  end if;

  update public.payments
  set
    status = 'completed',
    subscription_start_date = v_start_date,
    confirmed_by = v_actor_id,
    confirmed_at = pg_catalog.clock_timestamp(),
    payment_date = pg_catalog.clock_timestamp(),
    transaction_reference = coalesce(
      nullif(pg_catalog.btrim(p_transaction_reference), ''),
      transaction_reference
    )
  where id = p_payment_id;

  insert into public.member_subscriptions (
    id,
    tenant_id,
    branch_id,
    member_id,
    plan_id,
    start_date,
    end_date,
    amount,
    status
  ) values (
    v_subscription_id,
    v_tenant_id,
    v_branch_id,
    v_member_id,
    v_plan_id,
    v_start_date,
    v_end_date,
    v_amount,
    'active'
  );

  update public.payments
  set subscription_id = v_subscription_id
  where id = p_payment_id;

  insert into public.payment_events (
    tenant_id, branch_id, payment_id, event_type, from_status, to_status, actor_user_id, details
  ) values
  (
    v_tenant_id, v_branch_id, p_payment_id, 'completed', 'pending', 'completed', v_actor_id,
    case when v_method = 'upi'
      then 'UPI receipt confirmed by authorized staff; reference recorded.'
      else 'Cash receipt confirmed by authorized staff.'
    end
  ),
  (
    v_tenant_id, v_branch_id, p_payment_id, 'subscription_created', 'completed', 'completed', v_actor_id,
    'Subscription ' || v_subscription_id::text || ' created and linked atomically.'
  );

  return v_subscription_id;
end;
$function$;

create or replace function public.fail_pending_payment(
  p_payment_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payment public.payments%rowtype;
  v_actor_id uuid;
begin
  if p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) < 3 then
    raise exception 'Provide a reason for marking this payment failed.';
  end if;

  select * into v_payment
  from public.payments p
  where p.id = p_payment_id
  for update;

  if not found or v_payment.status <> 'pending' then
    raise exception 'Only a pending payment can be marked failed.';
  end if;

  select u.id into v_actor_id
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.status = 'active';

  if v_actor_id is null
    or not public.can_manage_gym_branch(v_payment.tenant_id, v_payment.branch_id) then
    raise exception 'You are not authorized to update this payment.';
  end if;

  update public.payments
  set status = 'failed', failed_by = v_actor_id, failed_at = pg_catalog.clock_timestamp()
  where id = p_payment_id;

  insert into public.payment_events (
    tenant_id, branch_id, payment_id, event_type, from_status, to_status, actor_user_id, details
  ) values (
    v_payment.tenant_id, v_payment.branch_id, p_payment_id, 'failed', 'pending', 'failed', v_actor_id,
    pg_catalog.btrim(p_reason)
  );
end;
$function$;

create or replace function public.refund_payment(
  p_payment_id uuid,
  p_reason text,
  p_refund_reference varchar default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_payment public.payments%rowtype;
  v_actor_id uuid;
begin
  if p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) < 3 then
    raise exception 'Provide a reason for refunding this payment.';
  end if;

  select * into v_payment
  from public.payments p
  where p.id = p_payment_id
  for update;

  if not found or v_payment.status <> 'completed' then
    raise exception 'Only a completed payment can be refunded.';
  end if;

  select u.id into v_actor_id
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.status = 'active';

  if v_actor_id is null
    or not public.can_manage_gym_branch(v_payment.tenant_id, v_payment.branch_id) then
    raise exception 'You are not authorized to refund this payment.';
  end if;

  if not exists (
    select 1
    from public.users u
    join public.tenant_users tu on tu.user_id = u.id
    join public.roles r on r.id = tu.role_id
    where u.auth_user_id = auth.uid()
      and u.status = 'active'
      and tu.tenant_id = v_payment.tenant_id
      and tu.status = 'active'
      and r.name = 'gym_owner'
  ) then
    raise exception 'Only a gym owner can approve a refund.';
  end if;

  if v_payment.subscription_id is not null then
    update public.member_subscriptions
    set status = 'cancelled'
    where id = v_payment.subscription_id
      and status = 'active';
  end if;

  update public.payments
  set
    status = 'refunded',
    refunded_by = v_actor_id,
    refunded_at = pg_catalog.clock_timestamp(),
    refund_reason = pg_catalog.btrim(p_reason),
    refund_reference = nullif(pg_catalog.btrim(p_refund_reference), '')
  where id = p_payment_id;

  insert into public.payment_events (
    tenant_id, branch_id, payment_id, event_type, from_status, to_status, actor_user_id, details
  ) values (
    v_payment.tenant_id, v_payment.branch_id, p_payment_id, 'refunded', 'completed', 'refunded', v_actor_id,
    pg_catalog.btrim(p_reason)
      || case when p_refund_reference is null then '' else ' Reference: ' || p_refund_reference end
  );
end;
$function$;

revoke all on function public.can_manage_gym_branch(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.can_manage_gym_branch(uuid, uuid)
  to authenticated;

revoke all on function public.create_pending_payment(uuid, uuid, date, varchar)
  from public, anon, authenticated, service_role;
grant execute on function public.create_pending_payment(uuid, uuid, date, varchar)
  to authenticated;

revoke all on function public.confirm_payment_and_create_subscription(uuid, date, varchar)
  from public, anon, authenticated, service_role;
grant execute on function public.confirm_payment_and_create_subscription(uuid, date, varchar)
  to authenticated;

revoke all on function public.fail_pending_payment(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.fail_pending_payment(uuid, text)
  to authenticated;

revoke all on function public.refund_payment(uuid, text, varchar)
  from public, anon, authenticated, service_role;
grant execute on function public.refund_payment(uuid, text, varchar)
  to authenticated;

-- Remove legacy direct-write policies and expose reads only through RLS.
drop policy if exists "Users can view tenant payments" on public.payments;
drop policy if exists "Users can create tenant payments" on public.payments;
drop policy if exists "Users can update tenant payments" on public.payments;
drop policy if exists payments_select_branch on public.payments;

create policy payments_select_branch
on public.payments
for select
to authenticated
using (public.can_manage_gym_branch(tenant_id, branch_id));

alter table public.payments enable row level security;
revoke all privileges on table public.payments
  from public, anon, authenticated, service_role;
grant select on table public.payments to authenticated;

drop policy if exists "Users can view tenant members" on public.members;
drop policy if exists "Users can create tenant members" on public.members;
drop policy if exists "Users can update tenant members" on public.members;
drop policy if exists members_select_branch on public.members;

create policy members_select_branch
on public.members
for select
to authenticated
using (public.can_manage_gym_branch(tenant_id, branch_id));

create policy members_insert_branch
on public.members
for insert
to authenticated
with check (public.can_manage_gym_branch(tenant_id, branch_id));

create policy members_update_branch
on public.members
for update
to authenticated
using (public.can_manage_gym_branch(tenant_id, branch_id))
with check (public.can_manage_gym_branch(tenant_id, branch_id));

alter table public.payment_events enable row level security;
create policy payment_events_select_branch
on public.payment_events
for select
to authenticated
using (public.can_manage_gym_branch(tenant_id, branch_id));
revoke all privileges on table public.payment_events
  from public, anon, authenticated, service_role;
grant select on table public.payment_events to authenticated;

drop policy if exists "member_subscriptions_select_tenant"
  on public.member_subscriptions;
drop policy if exists "member_subscriptions_insert_tenant"
  on public.member_subscriptions;
drop policy if exists "member_subscriptions_update_tenant"
  on public.member_subscriptions;
drop policy if exists member_subscriptions_select_branch
  on public.member_subscriptions;

create policy member_subscriptions_select_branch
on public.member_subscriptions
for select
to authenticated
using (public.can_manage_gym_branch(tenant_id, branch_id));

revoke all privileges on table public.member_subscriptions
  from public, anon, authenticated, service_role;
grant select on table public.member_subscriptions to authenticated;

commit;
