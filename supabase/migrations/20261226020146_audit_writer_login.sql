-- The restricted audit writer connects directly through the Supabase session pooler.
-- Keep its password managed outside migrations; this only enables LOGIN.
ALTER ROLE pool_shield_audit_writer LOGIN;
