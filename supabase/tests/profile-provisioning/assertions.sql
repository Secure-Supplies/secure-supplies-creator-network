\set ON_ERROR_STOP on

-- New signup creates a profile; user metadata cannot assign elevated roles.
INSERT INTO auth.users (id, raw_user_meta_data)
VALUES (
  '00000000-0000-0000-0000-000000000002',
  '{"display_name":"New Test Creator","full_name":"Ignored Fallback","locale":"en-GB","role":"super_admin","is_admin":true}'
);

DO $$
DECLARE r public.profiles%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.profiles WHERE id='00000000-0000-0000-0000-000000000002';
  IF NOT FOUND THEN RAISE EXCEPTION 'new Auth user did not receive a profile'; END IF;
  IF r.display_name <> 'New Test Creator' THEN RAISE EXCEPTION 'display name mismatch: %',r.display_name; END IF;
  IF r.locale <> 'en-GB' THEN RAISE EXCEPTION 'locale mismatch: %',r.locale; END IF;
  IF r.role <> 'creator' THEN RAISE EXCEPTION 'untrusted metadata elevated role to %',r.role; END IF;
END $$;

-- Missing/invalid metadata receives safe defaults.
INSERT INTO auth.users (id, raw_user_meta_data)
VALUES (
  '00000000-0000-0000-0000-000000000003',
  '{"display_name":"   ","locale":"../../admin","role":"administrator"}'
);

DO $$
DECLARE r public.profiles%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.profiles WHERE id='00000000-0000-0000-0000-000000000003';
  IF NOT FOUND THEN RAISE EXCEPTION 'fallback Auth user did not receive a profile'; END IF;
  IF r.display_name <> 'New creator' THEN RAISE EXCEPTION 'fallback display name mismatch: %',r.display_name; END IF;
  IF r.locale <> 'en' THEN RAISE EXCEPTION 'invalid locale was not normalized: %',r.locale; END IF;
  IF r.role <> 'creator' THEN RAISE EXCEPTION 'fallback metadata elevated role to %',r.role; END IF;
END $$;

-- Existing identity predates the migration and is intentionally not backfilled.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id='00000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'migration unexpectedly backfilled an existing Auth identity';
  END IF;
END $$;

-- Direct invocation is denied to client/service roles; Auth trigger is the only entry point.
DO $$
BEGIN
  IF has_function_privilege('anon','public.handle_new_user()','EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute handle_new_user';
  END IF;
  IF has_function_privilege('authenticated','public.handle_new_user()','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can execute handle_new_user';
  END IF;
  IF has_function_privilege('service_role','public.handle_new_user()','EXECUTE') THEN
    RAISE EXCEPTION 'service_role can execute handle_new_user';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname='on_auth_user_created'
      AND tgrelid='auth.users'::regclass
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'auth.users signup trigger missing';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid='public.handle_new_user()'::regprocedure) IS NOT TRUE THEN
    RAISE EXCEPTION 'handle_new_user must be SECURITY DEFINER';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid='public.handle_new_user()'::regprocedure
      AND proconfig @> ARRAY['search_path=""']
  ) THEN
    RAISE EXCEPTION 'handle_new_user search_path is not empty/pinned';
  END IF;
END $$;

-- Deleting an Auth identity cascades its application profile.
DELETE FROM auth.users WHERE id='00000000-0000-0000-0000-000000000002';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id='00000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'profile did not cascade on Auth identity deletion';
  END IF;
END $$;

SELECT 'SUPABASE AUTH PROFILE PROVISIONING TESTS PASSED' AS result;
