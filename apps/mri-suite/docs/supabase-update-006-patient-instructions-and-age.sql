-- MRI Suite update 006: patient preparation instructions, age instead of date of birth, phone required, patient number optional
-- Paste ALL of this into Supabase > SQL Editor > New query, then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '005_multi_exam_and_survey.sql') THEN
    RAISE EXCEPTION 'Update 005 has not been applied yet – run supabase-update-005-multi-exam-and-survey.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '006_patient_instructions_and_age.sql') THEN
    RAISE EXCEPTION 'Update 006 is already applied – nothing was changed.';
  END IF;
END $$;

-- 006: patient preparation instructions (per examination + general/contrast/sedation), age instead of
--      date of birth at booking, phone required and hospital number optional.
SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 006 (patient instructions, age)', true);

-- Patients booked with an age only get an estimated date of birth; patients without a hospital number get a local MRI number.
ALTER TABLE patients
  ADD COLUMN dob_estimated boolean NOT NULL DEFAULT false,
  ADD COLUMN mrn_is_local  boolean NOT NULL DEFAULT false;
CREATE SEQUENCE IF NOT EXISTS local_mrn_seq START 1;
CREATE INDEX IF NOT EXISTS patients_phone_digits_idx ON patients (regexp_replace(coalesce(phone, ''), '\D', '', 'g'));

-- Patient-facing preparation text per examination (DRAFT until approved by the MRI unit).
ALTER TABLE exam_types
  ADD COLUMN patient_instructions        text,
  ADD COLUMN patient_sms                 text,
  ADD COLUMN arrive_early_min            int NOT NULL DEFAULT 30 CHECK (arrive_early_min BETWEEN 0 AND 180),
  ADD COLUMN patient_instructions_status text NOT NULL DEFAULT 'DRAFT' CHECK (patient_instructions_status IN ('DRAFT','APPROVED')),
  ADD COLUMN patient_instructions_approved_by uuid REFERENCES users(id),
  ADD COLUMN patient_instructions_approved_at timestamptz,
  ADD COLUMN patient_instructions_updated_by  uuid REFERENCES users(id),
  ADD COLUMN patient_instructions_updated_at  timestamptz;

-- Instructions that apply to every patient, to contrast examinations and to sedation.
CREATE TABLE patient_instruction_blocks (
  key         text PRIMARY KEY CHECK (key IN ('GENERAL','CONTRAST','SEDATION')),
  title       text NOT NULL,
  body        text NOT NULL,
  sms         text,
  status      text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED')),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  updated_by  uuid REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO patient_instruction_blocks (key, title, body, sms) VALUES
('GENERAL', 'For every MRI scan',
'Arrive 30 minutes before your appointment time (or earlier if your scan instructions say so).
Bring the request form, your ID or hospital card, and any previous scans or reports (CDs, films).
If you have an implant or device (pacemaker, defibrillator, cochlear implant, aneurysm clip, stent, joint replacement, pump), bring the implant card or operation notes.
Tell us BEFORE the day if you: have a pacemaker or other implant; have ever had metal in your eyes or body (e.g. welding, grinding, injury); are or may be pregnant; are afraid of closed spaces; have kidney disease; or have allergies.
Wear comfortable clothes without metal (zips, studs, underwire). Leave jewellery, watches and valuables at home.
Hearing aids, removable dentures, hairpins, wigs with clips and medicine patches will be removed before the scan.
Take your usual medicines and eat normally unless your scan instructions say otherwise (for example, fasting).
The scanner is noisy – you will be given ear protection. You need to lie still, and you can speak to the radiographer at any time.',
'Bring request form, ID and previous scans. Wear clothes without metal; no jewellery. Tell us about any implant, pacemaker or pregnancy.'),
('CONTRAST', 'Your scan includes a contrast injection',
'This scan includes an injection of contrast (dye) into a vein.
We need a recent kidney blood test (eGFR or creatinine), normally from the last 3 months. Bring the result if the test was done elsewhere.
Tell us about any previous reaction to contrast, allergies, asthma, kidney disease, diabetes, or if you are on dialysis.
Unless your scan instructions say you must fast, you may eat a light meal and drink water as normal.
If you are breastfeeding, you can continue to breastfeed as normal.',
'Contrast injection: bring a recent kidney blood test (eGFR) result.'),
('SEDATION', 'Children and patients needing sedation',
'Sedation or anaesthesia must be arranged with the MRI unit in advance.
You will be given separate fasting instructions.
You must come with a responsible adult who can take you home.',
'Sedation: follow the fasting instructions given and come with an adult escort.');

-- Examination-specific text (by examination code; codes without a match keep "no special preparation").
-- BEGIN exam instructions (also applied by scripts/seed.ts after it creates the examination types)
UPDATE exam_types SET patient_instructions = 'No special preparation is needed for this scan.' WHERE patient_instructions IS NULL;
UPDATE exam_types SET patient_instructions = v.txt, patient_sms = v.sms, arrive_early_min = v.early
FROM (VALUES
 ('ORB',  'Please do not wear eye make-up (mascara, eyeliner, eye shadow) – it can contain metal and spoil the pictures.
If you have ever had metal in your eyes (for example from grinding or welding), tell us before the day.', 'No eye make-up on the day.', 30),
 ('ABD',  'Do not eat for 4–6 hours before the scan. You may take small sips of water and your usual medicines.
You will be asked to hold your breath several times – practise holding your breath for about 20 seconds.', 'Nothing to eat for 4–6 hours before.', 30),
 ('MRCP', 'Do not eat or drink for 4–6 hours before the scan (small sips of water to take medicines are allowed).
You will be asked to hold your breath several times.', 'Nothing to eat or drink for 4–6 hours before.', 30),
 ('MRE',  'Do not eat for 4–6 hours before the scan.
Arrive 1 hour before your appointment time to drink a special liquid (about 1–1.5 litres over 45–60 minutes). You will need to use the toilet often afterwards.
An injection to relax the bowel (e.g. Buscopan) may be given – tell us if you have glaucoma, heart disease or difficulty passing urine.', 'Nothing to eat for 4–6 hours before. Arrive 1 hour early to drink the bowel liquid.', 60),
 ('PELF', 'Do not eat for 4 hours before the scan.
Follow the bladder instructions given at booking (usually: empty your bladder 1 hour before the scan, then drink 2 glasses of water).
Tell us if you have a coil (IUD). An injection to relax the bowel may be given.', 'Nothing to eat for 4 hours before. Bladder as instructed.', 30),
 ('PROS', 'Do not eat for 4 hours before the scan.
Empty your bowels before you come (you may be given a small enema).
If you have had a prostate biopsy, the scan is usually done at least 6 weeks after it. Some units also advise no ejaculation for 3 days before the scan.
An injection to relax the bowel may be given – tell us if you have glaucoma or heart disease.', 'Nothing to eat for 4 hours before. Empty your bowels before coming.', 30),
 ('BRST', 'If you still have periods, the scan is best done between day 7 and day 14 of your cycle (day 1 = first day of your period).
Bring previous mammograms or breast scans. Tell us if you have breast implants.
You will lie on your front for the scan.', 'Best on day 7–14 of your cycle. Bring previous mammograms.', 30),
 ('CARD', 'You will be asked to hold your breath many times – practise holding your breath for about 15 seconds.
Tell us if you have an irregular heartbeat.
If you are having a stress test: no caffeine (coffee, tea, cola, energy drinks, chocolate) for 24 hours before.
Take your usual medicines unless your doctor tells you otherwise.', 'Practise breath-holds. No caffeine for 24 hours if a stress test is planned.', 30),
 ('BRAINC', 'No special preparation beyond the contrast instructions.', NULL, 30)
) AS v(code, txt, sms, early)
WHERE exam_types.code = v.code;
-- END exam instructions

-- Staff-side: pelvic examinations are done fasted (bowel movement).
UPDATE prep_protocols SET fasting_hours = 4, updated_at = now() WHERE exam_category = 'Pelvis' AND fasting_hours IS NULL;

INSERT INTO schema_migrations(name) VALUES ('006_patient_instructions_and_age.sql');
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

SELECT 'Update 006 applied successfully' AS result;
