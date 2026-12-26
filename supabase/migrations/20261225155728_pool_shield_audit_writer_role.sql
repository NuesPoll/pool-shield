-- Idempotent grants and RLS policies for the dashboard-provisioned audit role.
-- The role password is managed in Supabase Dashboard, never in migrations.
-- LOGIN is enabled separately by the versioned audit_writer_login migration.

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

COMMENT ON TABLE public.admin_audit_events IS
  'Pool Shield append-only, hash-chained administrative audit events. Backend-only; restricted runtime role has SELECT and INSERT only.';
