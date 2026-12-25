-- PostgreSQL migration: append-only, hash-chained admin audit events.
-- This is tamper-evident, not tamper-proof against a database owner/superuser.
CREATE TABLE IF NOT EXISTS admin_audit_events (
  event_number BIGINT PRIMARY KEY CHECK (event_number > 0),
  id UUID NOT NULL UNIQUE,
  occurred_at TIMESTAMPTZ NOT NULL,
  actor_subject VARCHAR(256) NOT NULL,
  action VARCHAR(256) NOT NULL,
  target VARCHAR(256) NOT NULL,
  outcome VARCHAR(256) NOT NULL,
  request_id VARCHAR(256) NOT NULL,
  source_ip_hash CHAR(64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  previous_hash CHAR(64) NOT NULL CHECK (previous_hash ~ '^[a-f0-9]{64}$'),
  event_hash CHAR(64) NOT NULL CHECK (event_hash ~ '^[a-f0-9]{64}$')
);

CREATE INDEX IF NOT EXISTS admin_audit_actor_time_idx
  ON admin_audit_events (actor_subject, occurred_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_action_time_idx
  ON admin_audit_events (action, occurred_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_target_time_idx
  ON admin_audit_events (target, occurred_at DESC);

CREATE OR REPLACE FUNCTION reject_admin_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_events is append-only';
END;
$$;

DROP TRIGGER IF EXISTS admin_audit_no_update_delete ON admin_audit_events;
CREATE TRIGGER admin_audit_no_update_delete
  BEFORE UPDATE OR DELETE ON admin_audit_events
  FOR EACH ROW EXECUTE FUNCTION reject_admin_audit_mutation();

DROP TRIGGER IF EXISTS admin_audit_no_truncate ON admin_audit_events;
CREATE TRIGGER admin_audit_no_truncate
  BEFORE TRUNCATE ON admin_audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION reject_admin_audit_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON admin_audit_events FROM PUBLIC;
