-- MRI Suite update 007: MRI Documents & Forms library (consent, contrast and procedure checklists, export to PDF/Word)
-- Paste ALL of this into Supabase > SQL Editor > New query, then press Run. Safe: it stops if already applied.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM schema_migrations WHERE name = '006_patient_instructions_and_age.sql') THEN
    RAISE EXCEPTION 'Update 006 has not been applied yet – run supabase-update-006-patient-instructions-and-age.sql first. Nothing was changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '007_mri_documents.sql') THEN
    RAISE EXCEPTION 'Update 007 is already applied – nothing was changed.';
  END IF;
END $$;

-- 007: MRI documents & forms library (consent, contrast record, procedure checklists), exportable as PDF and Word.
SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 007 (MRI documents)', true);

CREATE TABLE mri_forms (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title              text NOT NULL,
  category           text NOT NULL DEFAULT 'OTHER' CHECK (category IN ('CONSENT','CONTRAST','PROCEDURE','OTHER')),
  description        text,
  body               text,               -- form written in the form language (src/lib/forms.ts); NULL for an uploaded file
  file_stored_name   text UNIQUE,        -- uploaded PDF / Word file (private storage)
  file_original_name text,
  file_mime          text,
  file_size          int,
  version            text NOT NULL DEFAULT '1.0',
  is_active          boolean NOT NULL DEFAULT true,
  sort_order         int NOT NULL DEFAULT 100,
  created_by         uuid REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         uuid REFERENCES users(id),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (body IS NOT NULL OR file_stored_name IS NOT NULL)
);

INSERT INTO permissions (code, module, description, is_sensitive) VALUES
  ('forms.view', 'MRI documents', 'View, print and download MRI documents and forms', false),
  ('forms.manage', 'MRI documents', 'Add, edit and archive MRI documents and forms', false)
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'forms.view' FROM roles WHERE code IN ('SUPERVISOR', 'MANAGEMENT', 'RADIOGRAPHER', 'NURSE', 'RECEPTIONIST', 'MR_SAFETY') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'forms.manage' FROM roles WHERE code IN ('SUPERVISOR', 'MR_SAFETY') ON CONFLICT DO NOTHING;

INSERT INTO mri_forms (title, category, description, sort_order, body) VALUES
('MRI Safety Questionnaire & Consent', 'CONSENT', 'Completed and signed by every patient on arrival, then checked by the radiographer.', 10, $f$
# Patient details
_ Full name | Preferred name
_ Patient number | Date of birth / Age | Sex
_ Examination | Weight (kg) | Height (cm)
_ Phone number | Address
> Please answer every question carefully. If you are not sure, tick Yes and tell the radiographer. Some implants and metal objects can be dangerous in the MRI scanner.
# Safety questions
? Have you had an MRI scan before?
? Do you have, or have you ever had, a cardiac pacemaker or internal defibrillator (ICD)?
? Have you ever had surgery or a procedure on any of the following?
  ? Head or brain – e.g. aneurysm clip, shunt
  ? Eyes – e.g. retinal tack, eye implant
  ? Ears – e.g. cochlear implant, stapedectomy
  ? Heart – e.g. artificial heart valve, loop recorder
  ? Blood vessels – e.g. stents, clips, coils, filters
  ? Any other part of the body – e.g. joint replacement, plates, screws
? Do you have any medical device inside or attached to your body (e.g. drug port, insulin pump, glucose monitor, neurostimulator)?
? Have you ever had an injury to your eyes involving metal (e.g. grinding, welding)? Tick Yes even if the metal was removed.
? Do you have any metal in your body from an injury, such as shrapnel or bullet fragments?
? Are you, or could you be, pregnant?
? Are you breastfeeding?
? Are you afraid of closed spaces (claustrophobic)?
List all previous operations or procedures, with the year:
|| Operation / procedure | Year *3
# Health conditions
[] Epilepsy / blackouts | Diabetes | Asthma | Kidney disease | Heart problems | Allergies
_ Allergies – please state
# Do you have any of the following?
[] Hearing aid | Dentures / dental plate | Artificial limb | Body piercings | Glass eye
[] Medicine patch | Tattoos / permanent make-up | Hair extensions / wig with clips | Smart watch or wearable
[] Coloured contact lenses | Magnetic eyelashes | None of these
> Before your scan you must remove all metal and electronic items: jewellery, watches, keys, phones, bank cards, coins, hair clips and body piercings. You may be asked to change into a hospital gown.
# Patient declaration and consent
I confirm that I have read and answered the questions above and that the information is correct to the best of my knowledge. The examination has been explained to me, including the need for hearing protection. I consent to the MRI examination and will remove all metal items before entering the scan room.
= Patient name | Signature | Date
= Parent / guardian (if under 18) | Relationship | Signature
Interpreter (if used): I have translated the questions and relayed the patient's answers.
= Interpreter name | Language | Signature
# For MRI department use only
_ Checked by (radiographer) | Signature | Date
[] Correct patient | Correct examination | Changed / metal-free | Final metal check done
[] Ear plugs given | Headphones given | Padding / positioning to prevent burns
_ Scanning radiographer | No. of series | Images sent to PACS (Yes / No)
$f$),
('MRI Contrast & Drug Administration Record', 'CONTRAST', 'Drug assessment, consent and administration record for gadolinium contrast and Buscopan.', 20, $f$
# Patient details
_ Full name | Patient number
_ Date of birth / Age | Weight (kg) | Examination
> Alert the radiographer if the patient is 75 years or older.
# Allergies and sensitivities
> Complete this section, or write NIL KNOWN, before any medicine is given. Include any history of asthma or hay fever.
|| Causative agent (medicine / substance) | Reaction (anaphylaxis / allergy / intolerance) | Recorded by | Date *2
# Drug assessment
? Do you have kidney problems, or are you under the care of a kidney doctor?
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
? Are you pregnant or breastfeeding?
> If any answer is YES, follow the departmental protocol and/or ask a radiologist before giving the medicine. The eGFR result should be from the last 3 months. If eGFR is below 30 mL/min/1.73m², refer to a radiologist.
_ eGFR result (mL/min/1.73m²) | Sample date
= Radiologist approval to proceed (name) | Signature | Date
# Patient declaration
It has been explained to me that an MRI contrast agent and/or a muscle relaxant may be needed. The benefits and possible side effects have been explained to me. I have answered the questions above to the best of my knowledge and I consent to receiving the injection if it is needed for a complete examination.
= Patient signature | Date
= Administering radiographer / nurse | Signature | Date
# Administration record
[] Given under protocol | Given under prescription
|| Drug and concentration | Dose | Route | Batch no. | Expiry | Given by | Time | 2nd check *4
_ Cannula size | No. of attempts | Inserted by
_ Pump filled by | Connected by | Flow rate (mL/s)
[] Left | Right | Elbow crease | Back of hand | Forearm | Deltoid (IM)
? Cannula removed after the procedure?
? Patient information leaflet given?
_ Reaction after injection (describe, or None) | Initials
$f$),
('MR Enterography Checklist', 'PROCEDURE', 'Fasting, oral contrast, Buscopan and scan checklist for MR enterography.', 30, $f$
# Patient details
_ Full name | Patient number | Date
_ Age | Weight (kg) | Referring doctor
# Before the scan
? Fasted for at least 4–6 hours?
? Preparation instructions understood?
? Contrast / Buscopan assessment completed (contrast record)?
? Kidney function (eGFR) available, if IV contrast is planned?
? Pregnancy excluded (if applicable)?
# Oral contrast
_ Oral contrast agent | Total volume (mL) | Start time | Finish time
> Usually 1–1.5 litres drunk steadily over 45–60 minutes before scanning. Follow the departmental protocol.
? Full volume taken?
? Nausea or vomiting?
# Antispasmodic (Buscopan)
_ Dose | Route | Time | Given by
? Contraindications checked?
# Scan
? Patient positioned as per protocol (prone / supine)?
? IV contrast given?
_ Scan start | Scan end | Radiographer
# After the scan
- Tell the patient to expect loose stools and to drink plenty of fluids.
- If Buscopan was given: do not drive until vision is clear; seek urgent help for a painful, red eye.
? Patient well before leaving?
= Radiographer | Signature | Date
$f$),
('MR Defecography (Proctogram) Checklist', 'PROCEDURE', 'Preparation, rectal gel and sequence checklist for MR defecography.', 40, $f$
# Patient details
_ Full name | Patient number | Date
_ Age | Sex | Referring doctor
# Before the scan
? Procedure explained, including privacy and dignity?
? Bladder emptied before the scan?
? Pregnancy excluded (if applicable)?
? Allergies checked (gel / latex)?
? Verbal consent obtained?
# Rectal gel
_ Gel used | Volume (mL) | Time filled | Filled by
[] Vaginal gel used (if protocol) | Chaperone present
_ Chaperone name
# Sequences acquired
[] Rest | Squeeze | Strain | Evacuation | Post-evacuation
? Patient able to evacuate in the scanner?
? Evacuation sequence repeated?
# After the scan
? Patient cleaned up and comfortable?
? Told how and when results will be given?
_ Notes
= Radiographer | Signature | Date
$f$),
('Cardiac MRI Checklist', 'PROCEDURE', 'ECG, breath-hold, contrast and stress checklist for cardiac MRI.', 50, $f$
# Patient details
_ Full name | Patient number | Date
_ Age | Weight (kg) | Height (cm)
_ Heart rate (bpm) | Blood pressure | Rhythm (regular / irregular)
# Before the scan
? Caffeine avoided for 24 hours (stress studies)?
? Beta-blockers stopped as instructed (stress studies)?
? Contrast assessment and eGFR checked?
? IV cannula inserted (size and site recorded)?
? ECG electrodes placed and good ECG trace obtained?
? Breath-hold instructions practised?
? Implants / devices checked (pacemaker, ICD, loop recorder)?
# Stress agent (if used)
_ Agent | Dose | Start time | Given by
? Resuscitation equipment and a doctor available?
? Symptoms during stress (chest pain, breathlessness)?
_ Symptoms / action taken
# Scan
[] Cine | T2 / oedema | Perfusion | Late gadolinium enhancement | Flow | T1 / T2 mapping
_ Scan start | Scan end | Radiographer
# After the scan
? Cannula removed and site checked?
? Patient well before leaving?
= Radiographer | Signature | Date
$f$);

INSERT INTO schema_migrations(name) VALUES ('007_mri_documents.sql');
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

SELECT 'Update 007 applied successfully' AS result;
