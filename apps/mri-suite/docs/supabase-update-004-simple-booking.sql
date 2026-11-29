-- MRI Suite update 004: simple booking (typed patient details, renal test, implant checklist)
-- Paste ALL of this into Supabase > SQL Editor > New query, then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '003_appointment_audit_and_24x7.sql') THEN
    RAISE EXCEPTION 'Earlier setup not found in this database – nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '004_simple_booking.sql') THEN
    RAISE EXCEPTION 'Update 004 is already applied – nothing was changed.';
  END IF;
END $$;

-- =====================================================================
-- Migration 004 – simple booking (patients are registered on another platform)
-- New appointment fields: requested-by name, preparation instructions given,
-- renal function test readiness, implant declared + simple implant checklist.
-- All on the appointments table, so the automatic audit trail records them.
-- =====================================================================

-- Label the back-fill updates below in the appointment audit trail.
SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 004 (simple booking)', true);

ALTER TABLE appointments
  ADD COLUMN requested_by              text,
  ADD COLUMN prep_instructions_given   boolean NOT NULL DEFAULT false,
  ADD COLUMN prep_instructions_note    text,
  ADD COLUMN renal_test_status         text NOT NULL DEFAULT 'NOT_REQUIRED'
             CHECK (renal_test_status IN ('NOT_REQUIRED','PENDING','READY')),
  ADD COLUMN renal_test_result         text,
  ADD COLUMN renal_test_date           date,
  ADD COLUMN implant_declared          text NOT NULL DEFAULT 'NO'
             CHECK (implant_declared IN ('NO','YES','UNKNOWN')),
  ADD COLUMN implant_type              text,
  ADD COLUMN implant_details           text,
  ADD COLUMN implant_mr_status         text
             CHECK (implant_mr_status IN ('MR_SAFE','MR_CONDITIONAL','MR_UNSAFE','UNKNOWN')),
  ADD COLUMN implant_verified          boolean NOT NULL DEFAULT false,
  ADD COLUMN implant_compatible        text
             CHECK (implant_compatible IN ('YES','NO','UNKNOWN')),
  ADD COLUMN implant_ready             boolean NOT NULL DEFAULT false,
  ADD COLUMN implant_notes             text,
  ADD COLUMN implant_checked_by        uuid REFERENCES users(id),
  ADD COLUMN implant_checked_at        timestamptz;

-- Contrast examinations already in the system are marked as having their renal result ready
-- only if a preparation record holds an eGFR; otherwise "pending" for future, "not required" for past.
UPDATE appointments a SET renal_test_status = 'READY',
       renal_test_result = 'eGFR ' || pp.egfr_value, renal_test_date = pp.egfr_date
  FROM patient_preparations pp
 WHERE pp.appointment_id = a.id AND a.contrast AND pp.egfr_value IS NOT NULL;
UPDATE appointments SET renal_test_status = 'PENDING'
 WHERE contrast AND renal_test_status = 'NOT_REQUIRED' AND status = 'BOOKED';

-- Clinical details are optional on this platform (held on the main hospital system).
ALTER TABLE appointments ALTER COLUMN clinical_indication DROP NOT NULL,
                         ALTER COLUMN referring_doctor DROP NOT NULL,
                         ALTER COLUMN referring_department DROP NOT NULL;

INSERT INTO schema_migrations(name) VALUES ('004_simple_booking.sql');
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

SELECT 'Update 004 applied successfully' AS result;
