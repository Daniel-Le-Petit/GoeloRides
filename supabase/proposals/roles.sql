-- Review only. Outside migrations. No profile or auth data changes.
begin;

-- Keep the existing API names for dependent policies and RPCs.
create or replace function public._goelo_caller_is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.role() = 'authenticated', false)
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;

create or replace function public._goelo_jwt_is_admin()
returns boolean language sql stable security invoker set search_path = '' as $$
  select public._goelo_caller_is_admin()
$$;

create or replace function public._home_alerts_is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select public._goelo_caller_is_admin()
$$;

-- Table grants override column revokes. Keep id for PostgREST upserts.
-- Existing own-row RLS remains active. Role defaults to user.
revoke insert, update on public.profiles from public, anon, authenticated;
revoke insert(role), update(role) on public.profiles from public, anon, authenticated;
grant insert(id,pseudo,username,cyclist_level,city,display_name),
      update(id,pseudo,username,cyclist_level,city,display_name)
on public.profiles to authenticated;

do $$
begin
  if has_column_privilege('authenticated','public.profiles','role','INSERT')
     or has_column_privilege('authenticated','public.profiles','role','UPDATE')
     or has_column_privilege('anon','public.profiles','role','INSERT')
     or has_column_privilege('anon','public.profiles','role','UPDATE') then
    raise exception 'Unexpected inherited profile permissions';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.goelo_admin_set_team_rider(p_target_email text, p_goelo_admin boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
DECLARE
  v_email text;
  n int;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'auth_required');
  END IF;

  IF NOT public._goelo_caller_is_admin() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
  END IF;

  v_email := lower(trim(p_target_email));
  IF v_email IS NULL OR length(v_email) < 5 OR position('@' IN v_email) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_email');
  END IF;

  UPDATE auth.users
  SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('goelo_admin', p_goelo_admin)
  WHERE lower(email) = v_email;

  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'user_not_found');
  END IF;

  RETURN jsonb_build_object('ok', true, 'updated_rows', n);
END;
$function$;

CREATE OR REPLACE FUNCTION public.route_create(p_track_name text, p_group_label text, p_pace_label text, p_front_config jsonb, p_sort_order smallint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id text;
  v_sort smallint := coalesce(nullif(p_sort_order, 0::smallint), 50::smallint);
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'auth_required');
  END IF;

  -- Preserve the existing editor entitlement only for confirmed Ride Leaders.
  IF NOT public._goelo_caller_is_admin() AND NOT (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'team_rider')
    AND coalesce(auth.jwt()->'app_metadata'->>'goelo_admin' IN ('true','t','1'), false)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
  END IF;

  IF length(trim(p_track_name)) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;
  IF (SELECT count(*)::int FROM public.routes WHERE route_kind = 'custom') >= 40 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'limit_reached');
  END IF;

  v_id := 'c_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);

  INSERT INTO public.routes (id, track_name, group_label, pace_label, sort_order, is_active, route_kind, front_config)
  VALUES (
    v_id,
    trim(p_track_name),
    nullif(trim(p_group_label), ''),
    nullif(trim(p_pace_label), ''),
    v_sort,
    true,
    'custom',
    coalesce(p_front_config, '{}'::jsonb)
  );

  RETURN jsonb_build_object('ok', true, 'route_id', v_id);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'error', 'duplicate_id');
END;
$function$;

CREATE OR REPLACE FUNCTION public.route_delete(p_route_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id text;
  cur_ids text[];
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'auth_required');
  END IF;

  IF NOT public._goelo_caller_is_admin() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
  END IF;

  IF p_route_id IS NULL OR length(trim(p_route_id)) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;

  v_id := trim(p_route_id);

  IF v_id IN ('falaises', 'brehec', 'boucle') THEN
    SELECT hidden_builtin_route_ids INTO cur_ids FROM public.goelo_site_flags WHERE id = 1 FOR UPDATE;
    IF NOT FOUND OR cur_ids IS NULL THEN
      INSERT INTO public.goelo_site_flags (id, hidden_builtin_route_ids)
      VALUES (1, ARRAY[v_id]::text[]);
    ELSIF NOT (v_id = ANY(cur_ids)) THEN
      UPDATE public.goelo_site_flags
      SET hidden_builtin_route_ids = array_append(hidden_builtin_route_ids, v_id)
      WHERE id = 1;
    END IF;
    RETURN jsonb_build_object('ok', true, 'route_id', v_id, 'kind', 'builtin_hidden');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.routes r
    WHERE r.id = v_id AND r.route_kind = 'custom' AND r.is_active
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found_or_fixed');
  END IF;

  UPDATE public.routes
  SET is_active = false
  WHERE id = v_id AND route_kind = 'custom';

  RETURN jsonb_build_object('ok', true, 'route_id', v_id, 'kind', 'custom_disabled');
END;
$function$;

CREATE OR REPLACE FUNCTION public.route_update(p_route_id text, p_track_name text, p_group_label text, p_pace_label text, p_front_config jsonb, p_sort_order smallint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sort smallint;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'auth_required');
  END IF;

  -- Preserve the existing editor entitlement only for confirmed Ride Leaders.
  IF NOT public._goelo_caller_is_admin() AND NOT (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'team_rider')
    AND coalesce(auth.jwt()->'app_metadata'->>'goelo_admin' IN ('true','t','1'), false)
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
  END IF;

  IF p_route_id IS NULL OR length(trim(p_route_id)) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.routes r
    WHERE r.id = trim(p_route_id)
      AND r.is_active
      AND (
        r.route_kind = 'custom'
        OR r.id IN ('falaises', 'brehec', 'boucle')
      )
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found_or_fixed');
  END IF;

  IF length(trim(p_track_name)) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;

  SELECT r.sort_order INTO v_sort
  FROM public.routes r
  WHERE r.id = trim(p_route_id);

  IF p_sort_order IS NOT NULL AND p_sort_order <> 0::smallint THEN
    v_sort := p_sort_order;
  END IF;

  UPDATE public.routes
  SET
    track_name = trim(p_track_name),
    group_label = nullif(trim(p_group_label), ''),
    pace_label = nullif(trim(p_pace_label), ''),
    front_config = coalesce(p_front_config, '{}'::jsonb),
    sort_order = v_sort
  WHERE id = trim(p_route_id)
    AND is_active
    AND (
      route_kind = 'custom'
      OR id IN ('falaises', 'brehec', 'boucle')
    );

  RETURN jsonb_build_object('ok', true, 'route_id', trim(p_route_id));
END;
$function$;

commit;
