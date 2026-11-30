-- MRI Suite update 005: several examinations per appointment, contrast during/after scan, patient survey
-- Paste ALL of this into Supabase > SQL Editor > New query, then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '004_simple_booking.sql') THEN
    RAISE EXCEPTION 'Update 004 has not been applied yet – run supabase-update-004-simple-booking.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '005_multi_exam_and_survey.sql') THEN
    RAISE EXCEPTION 'Update 005 is already applied – nothing was changed.';
  END IF;
END $$;

-- 005: several examinations / body regions per appointment, contrast documented during/after scanning,
--      and the anonymous MRI patient satisfaction survey.
SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 005 (multi-exam, survey)', true);

-- One appointment can cover more than one examination (e.g. brain + cervical spine) and body region.
-- exam_type_id / body_region remain the first (primary) entry so existing reports keep working.
ALTER TABLE appointments
  ADD COLUMN additional_exam_type_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN body_regions             text[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION exam_label(primary_id uuid, extra uuid[]) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT string_agg(e.name, ' + ' ORDER BY x.ord)
    FROM unnest(ARRAY[primary_id] || COALESCE(extra, '{}')) WITH ORDINALITY AS x(id, ord)
    JOIN exam_types e ON e.id = x.id
$$;

-- Patient satisfaction survey (anonymous; no patient identifiers are collected).
CREATE TABLE survey_responses (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hospital_id    uuid REFERENCES hospitals(id),
  submitted_at   timestamptz NOT NULL DEFAULT now(),
  survey_version text NOT NULL,
  language       text NOT NULL DEFAULT 'en',
  visit_date     date,
  patient_type   text CHECK (patient_type IN ('OUTPATIENT','INPATIENT','EMERGENCY')),
  respondent     text CHECK (respondent IN ('PATIENT','RELATIVE','OTHER')),
  first_mri      boolean,
  age_band       text CHECK (age_band IN ('UNDER_18','18_34','35_54','55_74','75_PLUS')),
  sex            text CHECK (sex IN ('FEMALE','MALE','OTHER','PREFER_NOT')),
  answers        jsonb NOT NULL,                 -- {item_key: 1..5 | 0 = not applicable}
  overall_rating smallint CHECK (overall_rating BETWEEN 1 AND 5),
  recommend      smallint CHECK (recommend BETWEEN 0 AND 10),
  liked_most     text,
  improve        text,
  source         text NOT NULL DEFAULT 'QR' CHECK (source IN ('QR','LINK','KIOSK')),
  client_hash    text                            -- salted hash of the network address, for rate limiting only
);
CREATE INDEX survey_responses_at_idx ON survey_responses (submitted_at);
CREATE INDEX survey_responses_client_idx ON survey_responses (client_hash, submitted_at);

INSERT INTO permissions (code, module, description, is_sensitive) VALUES
  ('feedback.view', 'Patient feedback', 'View patient satisfaction survey results', false),
  ('feedback.share', 'Patient feedback', 'Show / print the survey link and QR code', false)
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'feedback.view' FROM roles WHERE code IN ('SUPERVISOR', 'MANAGEMENT') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'feedback.share' FROM roles WHERE code IN ('SUPERVISOR', 'MANAGEMENT', 'RADIOGRAPHER', 'NURSE', 'RECEPTIONIST', 'MR_SAFETY') ON CONFLICT DO NOTHING;

INSERT INTO schema_migrations(name) VALUES ('005_multi_exam_and_survey.sql');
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

SELECT 'Update 005 applied successfully' AS result;
