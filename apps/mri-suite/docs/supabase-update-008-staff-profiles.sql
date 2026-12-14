-- MRI Suite update 008: staff profiles for existing radiographer / nurse / supervisor / MR safety logins
-- (so they appear in the "Assigned radiographer" and scanning radiographer lists).
-- Paste ALL of this into Supabase > SQL Editor > New query (project tbh-mri-suite), then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '007_mri_documents.sql') THEN
    RAISE EXCEPTION 'Update 007 has not been applied yet – run supabase-update-007-mri-documents.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '008_staff_profiles_for_users.sql') THEN
    RAISE EXCEPTION 'Update 008 is already applied – nothing was changed.';
  END IF;
END $$;

-- 008: every clinical user account (radiographer, nurse, supervisor, MR safety) gets a staff profile,
--      so it appears in the radiographer / nurse lists used for bookings, scanning and the duty rota.
SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 008 (staff profiles for users)', true);

WITH missing AS (
  SELECT u.id AS user_id, u.username, u.full_name, u.email, r.name AS designation, gen_random_uuid() AS staff_id
    FROM users u JOIN roles r ON r.id = u.role_id
   WHERE u.staff_id IS NULL AND r.code IN ('RADIOGRAPHER','NURSE','SUPERVISOR','MR_SAFETY')
), created AS (
  INSERT INTO staff (id, hospital_id, staff_no, full_name, designation, email)
  SELECT m.staff_id, (SELECT id FROM hospitals WHERE is_active ORDER BY created_at LIMIT 1),
         CASE WHEN EXISTS (SELECT 1 FROM staff s WHERE s.staff_no = 'TBH-' || upper(m.username)) THEN 'TBH-' || upper(m.username) || '-' || left(m.staff_id::text, 4)
              ELSE 'TBH-' || upper(m.username) END,
         m.full_name, m.designation, m.email
    FROM missing m
  RETURNING id
)
UPDATE users u SET staff_id = m.staff_id, updated_at = now() FROM missing m WHERE u.id = m.user_id AND m.staff_id IN (SELECT id FROM created);
INSERT INTO schema_migrations(name) VALUES ('008_staff_profiles_for_users.sql');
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

SELECT 'Update 008 applied successfully' AS result;
