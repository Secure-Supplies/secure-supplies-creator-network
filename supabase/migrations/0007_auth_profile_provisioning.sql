-- Secure Supplies Creator Network
-- Migration 0007: provision an application profile for each new Supabase Auth user.
--
-- The live audit found auth.users records without matching public.profiles rows
-- and no auth.users INSERT trigger. The application role column defaults to
-- 'creator'. Do not trust role or permission fields from user metadata.
--
-- This migration handles FUTURE signups only. It intentionally does not
-- backfill existing auth.users rows because existing identities must be
-- reconciled with an approved owner/staff role mapping first.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_display_name text;
  v_locale text;
BEGIN
  v_display_name := left(
    coalesce(
      nullif(btrim(NEW.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
      'New creator'
    ),
    120
  );

  v_locale := coalesce(
    nullif(btrim(NEW.raw_user_meta_data ->> 'locale'), ''),
    'en'
  );

  IF length(v_locale) > 16
     OR v_locale !~ '^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8})*$' THEN
    v_locale := 'en';
  END IF;

  -- Never accept role, status, compliance or privilege values from
  -- user-controlled auth metadata. The profiles table default grants only
  -- the ordinary 'creator' role.
  INSERT INTO public.profiles (id, display_name, locale)
  VALUES (NEW.id, v_display_name, v_locale)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;

-- Trigger-only function: no client role should be able to call it directly.
REVOKE ALL ON FUNCTION public.handle_new_user()
  FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

COMMENT ON FUNCTION public.handle_new_user() IS
  'Creates a least-privilege creator profile for future Supabase Auth users; ignores user-supplied role metadata; trigger-only.';
