\set ON_ERROR_STOP on

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;

CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  raw_user_meta_data jsonb
);

CREATE TYPE public.app_role AS ENUM (
  'public', 'creator', 'reviewer', 'finance', 'administrator', 'super_admin'
);

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120),
  role public.app_role NOT NULL DEFAULT 'creator',
  locale text NOT NULL DEFAULT 'en',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Existing Auth identity predates migration 0007. It must not be silently
-- assigned a role or backfilled by the future-signup trigger.
INSERT INTO auth.users (id, raw_user_meta_data)
VALUES ('00000000-0000-0000-0000-000000000001', '{"display_name":"Existing identity","role":"administrator"}');

SELECT 'FIXTURE READY' AS result;
