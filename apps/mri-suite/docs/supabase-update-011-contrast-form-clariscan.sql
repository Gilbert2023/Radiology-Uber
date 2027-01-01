-- MRI Suite update 011: MRI Contrast & Drug Administration Record v1.2 (Clariscan / ACR guidance, eGFR check from age 65).
-- Paste ALL of this into Supabase > SQL Editor > New query (project tbh-mri-suite), then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '010_contrast_age_alert.sql') THEN
    RAISE EXCEPTION 'Update 010 has not been applied yet – run supabase-update-010-contrast-age-alert.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '011_contrast_form_clariscan.sql') THEN
    RAISE EXCEPTION 'Update 011 is already applied – nothing was changed.';
  END IF;
END $$;

SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 011 (contrast form v1.2)', true);
-- 011: contrast record updated for Clariscan and ACR guidance (v1.2): previous gadolinium reaction,
-- dialysis / acute kidney injury, pregnancy rule, measured weight and dose check, reaction and leakage steps,
-- eGFR check from age 65. Only replaces version 1.1 (keeps a form someone has since changed in the app).
UPDATE mri_forms
   SET body = $f$
# Patient details
_ Full name | Patient number
_ Date of birth / Age | Weight (kg) – measured, not estimated | Examination
> Patient aged 65 or older, or with any YES answer under kidney function below: check a recent eGFR (within the last 3 months) before giving gadolinium contrast. If eGFR is below 30 mL/min/1.73m², refer to a radiologist before contrast is given.
# Allergies and sensitivities
> Complete this section, or write NIL KNOWN, before any medicine is given. Include any history of asthma or hay fever. Shellfish allergy or asthma alone does not need premedication.
|| Causative agent (medicine / substance) | Reaction (anaphylaxis / allergy / intolerance) | Recorded by | Date *2
# Drug assessment
? Have you ever had a reaction to MRI (gadolinium) contrast?
> A previous reaction to gadolinium is the most important risk. If YES, do not give contrast until a radiologist has reviewed the patient. Steroid premedication takes 12–13 hours by mouth or 4–5 hours IV; shorter courses have not been shown to work.
Kidney function:
  ? Do you have kidney problems, or are you under the care of a kidney doctor?
  ? Are you on dialysis?
  ? Recent sudden illness or acute kidney injury?
  ? Have you had, or are you waiting for, a kidney or liver transplant?
  ? Are you taking medicine for high blood pressure?
  ? Do you have diabetes?
For contrast (gadolinium):
  ? History of seizures?
  ? Unstable asthma?
  ? Allergies that needed treatment?
  ? Gadolinium injection in the last 7 days?
For Buscopan (hyoscine butylbromide):
  ? Heart problems?
  ? Glaucoma?
  ? Difficulty passing urine (urinary retention)?
  ? Myasthenia gravis?
  ? Thyrotoxicosis (overactive thyroid)?
  ? Megacolon / paralytic ileus?
  ? Taking anticoagulants (intramuscular injection only)?
? Are you pregnant, or could you be pregnant?
> Pregnancy: give gadolinium only if essential, after the radiologist and referring doctor have discussed it, it is documented, and the patient consents. Breastfeeding mothers can continue breastfeeding after the scan.
> If any answer is YES, follow the departmental protocol and/or ask a radiologist before giving the medicine. On dialysis: time an elective scan just before the next planned dialysis session; do not add or change dialysis.
_ eGFR result (mL/min/1.73m²) | Sample date
= Radiologist approval to proceed (name) | Signature | Date
# Patient declaration
It has been explained to me that an MRI contrast agent and/or a muscle relaxant may be needed. The benefits and possible side effects have been explained to me. I have answered the questions above to the best of my knowledge and I consent to receiving the injection if it is needed for a complete examination.
= Patient signature | Date
= Administering radiographer / nurse | Signature | Date
# Administration record
[] Given under protocol | Given under prescription
[] Clariscan (gadoteric acid) 0.5 mmol/mL | Buscopan 20 mg/mL | Other (write below)
> Clariscan dose check: 0.1 mmol/kg = 0.2 mL/kg (50 kg = 10 mL, 60 kg = 12 mL, 70 kg = 14 mL, 80 kg = 16 mL). Use the measured weight and follow the prescription and product leaflet.
|| Drug and concentration | Dose | Route | Batch no. | Expiry | Given by | Time | 2nd check *4
_ Cannula size | No. of attempts | Inserted by
_ Pump filled by | Connected by | Flow rate (mL/s)
[] Left | Right | Elbow crease | Back of hand | Forearm | Deltoid (IM)
? Cannula removed after the procedure?
? Patient information leaflet given?
> If the patient reacts: stop the injection, take the patient out of the scan room (Zone IV) before treating, and call for help. Emergency drugs and equipment stay outside Zone IV unless labelled MR Conditional.
> Leakage into the arm (extravasation): judge by symptoms, not volume. Get an urgent surgical review for severe pain, numbness, blistering or poor circulation.
_ Reaction after injection (describe, or None) | Initials
$f$,
       version = '1.2', updated_at = now()
 WHERE category = 'CONTRAST' AND version = '1.1';
INSERT INTO schema_migrations(name) VALUES ('011_contrast_form_clariscan.sql');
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

SELECT 'Update 011 applied successfully' AS result;
