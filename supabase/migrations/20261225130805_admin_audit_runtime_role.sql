-- Dedicated, non-owner role for the Pool Shield admin audit runtime.
-- A separate LOGIN role is created by the operator and granted membership in this role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pool_shield_audit_writer') THEN
    CREATE ROLE pool_shield_audit_writer
      NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;

REVOKE ALL ON TABLE public.admin_audit_events FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO pool_shield_audit_writer;
GRANT SELECT, INSERT ON TABLE public.admin_audit_events TO pool_shield_audit_writer;
ALTER ROLE pool_shield_audit_writer SET search_path = pg_catalog, public;
