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
