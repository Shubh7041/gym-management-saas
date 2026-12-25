begin;

create or replace function public.complete_gym_owner_signup(
  p_full_name text,
  p_gym_name text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_auth_user_id uuid := auth.uid();
  v_email text;
  v_role_id uuid;
  v_existing_tenant_id uuid;
  v_existing_role text;
  v_existing_status text;
  v_tenant_id uuid;
  v_slug_base text;
  v_slug text;
begin
  if v_auth_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if p_full_name is null
    or pg_catalog.length(pg_catalog.btrim(p_full_name)) < 2
    or pg_catalog.length(pg_catalog.btrim(p_full_name)) > 150 then
    raise exception 'Name must be between 2 and 150 characters.';
  end if;

  if p_gym_name is null
    or pg_catalog.length(pg_catalog.btrim(p_gym_name)) < 2
    or pg_catalog.length(pg_catalog.btrim(p_gym_name)) > 150 then
    raise exception 'Gym name must be between 2 and 150 characters.';
  end if;

  select au.email
    into v_email
  from auth.users as au
  where au.id = v_auth_user_id
    and au.email_confirmed_at is not null
  for update;

  if not found then
    raise exception 'Confirm your email before finishing account setup.';
  end if;

  select tu.tenant_id, r.name, tu.status
    into v_existing_tenant_id, v_existing_role, v_existing_status
  from public.users as u
  join public.tenant_users as tu on tu.user_id = u.id
  join public.roles as r on r.id = tu.role_id
  where u.auth_user_id = v_auth_user_id
  order by tu.created_at
  limit 1;

  if found then
    if v_existing_role = 'gym_owner' and v_existing_status = 'active' then
      return v_existing_tenant_id;
    end if;

    raise exception 'This account already has a gym membership.';
  end if;

  select r.id
    into v_role_id
  from public.roles as r
  where r.name = 'gym_owner';

  if v_role_id is null then
    raise exception 'The gym_owner role is missing. Apply the core role seed first.';
  end if;

  v_slug_base := pg_catalog.btrim(
    pg_catalog.regexp_replace(
      pg_catalog.lower(pg_catalog.btrim(p_gym_name)),
      '[^a-z0-9]+',
      '-',
      'g'
    ),
    '-'
  );

  if v_slug_base = '' then
    v_slug_base := 'gym';
  end if;

  v_slug := pg_catalog.left(v_slug_base, 75)
    || '-'
    || pg_catalog.substr(
      pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
      1,
      12
    );

  insert into public.users (auth_user_id, full_name, email)
  values (v_auth_user_id, pg_catalog.btrim(p_full_name), v_email);

  insert into public.tenants (name, slug, email)
  values (pg_catalog.btrim(p_gym_name), v_slug, v_email)
  returning id into v_tenant_id;

  insert into public.branches (tenant_id, name)
  values (v_tenant_id, 'Main Branch');

  insert into public.tenant_users (tenant_id, user_id, role_id)
  select v_tenant_id, u.id, v_role_id
  from public.users as u
  where u.auth_user_id = v_auth_user_id;

  return v_tenant_id;
end;
$function$;

revoke all on function public.complete_gym_owner_signup(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.complete_gym_owner_signup(text, text)
  to authenticated;

commit;
