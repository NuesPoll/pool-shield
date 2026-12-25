-- Dedicated runtime identity for the Pool Shield admin audit API.
-- Password is managed separately in Supabase and is never stored in migrations.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pool_shield_audit_writer') THEN
    CREATE ROLE pool_shield_audit_writer;
  END IF;
END
$$;

ALTER ROLE pool_shield_audit_writer
  WITH LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT USAGE ON SCHEMA public TO pool_shield_audit_writer;

REVOKE ALL ON TABLE public.admin_audit_events
  FROM PUBLIC, anon, authenticated, pool_shield_audit_writer;
GRANT SELECT, INSERT ON TABLE public.admin_audit_events TO pool_shield_audit_writer;

DROP POLICY IF EXISTS audit_writer_read_events ON public.admin_audit_events;
CREATE POLICY audit_writer_read_events
  ON public.admin_audit_events
  FOR SELECT TO pool_shield_audit_writer
  USING (true);

DROP POLICY IF EXISTS audit_writer_insert_events ON public.admin_audit_events;
CREATE POLICY audit_writer_insert_events
  ON public.admin_audit_events
  FOR INSERT TO pool_shield_audit_writer
  WITH CHECK (true);

COMMENT ON ROLE pool_shield_audit_writer IS
  'Pool Shield admin audit API runtime identity; SELECT and INSERT only on public.admin_audit_events.';
