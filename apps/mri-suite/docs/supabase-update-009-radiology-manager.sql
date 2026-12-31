-- MRI Suite update 009: adds the "Radiology Manager" role.
-- Paste ALL of this into Supabase > SQL Editor > New query (project tbh-mri-suite), then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '008_staff_profiles_for_users.sql') THEN
    RAISE EXCEPTION 'Update 008 has not been applied yet – run supabase-update-008-staff-profiles.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '009_radiology_manager_role.sql') THEN
    RAISE EXCEPTION 'Update 009 is already applied – nothing was changed.';
  END IF;
END $$;

-- 009: new "Radiology Manager" role (departmental management, no clinical record editing).
-- Only adds the role to an existing database; a brand-new database gets it from the seed script.
INSERT INTO roles (code, name, description)
SELECT 'RADIOLOGY_MANAGER', 'Radiology Manager', 'Departmental management: dashboards, reports, staffing, incidents, quality and documents. No clinical record editing.'
 WHERE EXISTS (SELECT 1 FROM roles)
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN (VALUES
  ('dashboard.executive'),
  ('dashboard.command'),
  ('analytics.view'),
  ('reports.export'),
  ('appointments.view'),
  ('appointments.audit'),
  ('feedback.view'),
  ('feedback.share'),
  ('forms.view'),
  ('forms.manage'),
  ('staff.view'),
  ('staff.manage'),
  ('roster.manage'),
  ('leave.approve'),
  ('incidents.report'),
  ('incidents.view'),
  ('incidents.manage'),
  ('qc.view'),
  ('maintenance.view'),
  ('cleaning.view'),
  ('protocols.view'),
  ('contrast.view'),
  ('pacs.view'),
  ('admin.audit')
) AS p(code)
 WHERE r.code = 'RADIOLOGY_MANAGER'
ON CONFLICT DO NOTHING;
INSERT INTO schema_migrations(name) VALUES ('009_radiology_manager_role.sql');
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated';
  END IF;
END $$;
COMMIT;

SELECT 'Update 009 applied successfully' AS result;
