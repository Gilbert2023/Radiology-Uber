-- MRI Suite update 010: clearer "75 years or older" alert on the MRI Contrast & Drug Administration Record.
-- Paste ALL of this into Supabase > SQL Editor > New query (project tbh-mri-suite), then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '009_radiology_manager_role.sql') THEN
    RAISE EXCEPTION 'Update 009 has not been applied yet – run supabase-update-009-radiology-manager.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '010_contrast_age_alert.sql') THEN
    RAISE EXCEPTION 'Update 010 is already applied – nothing was changed.';
  END IF;
END $$;

SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 010 (contrast age alert)', true);
-- 010: clearer age alert on the MRI Contrast & Drug Administration Record.
-- Only changes the form if the original sentence is still there (keeps any edits made in the app).
UPDATE mri_forms
   SET body = replace(body,
         '> Alert the radiographer if the patient is 75 years or older.',
         '> Patient aged 75 or older: check a recent eGFR (within the last 3 months) before giving gadolinium contrast. If eGFR is below 30 mL/min/1.73m², refer to a radiologist before contrast is given.'),
       version = '1.1', updated_at = now()
 WHERE category = 'CONTRAST'
   AND position('> Alert the radiographer if the patient is 75 years or older.' in body) > 0;
INSERT INTO schema_migrations(name) VALUES ('010_contrast_age_alert.sql');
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

SELECT 'Update 010 applied successfully' AS result;
