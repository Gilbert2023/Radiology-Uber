-- 007: MRI SafeScreen – camera-captured safety screening forms, stored centrally.
--      Each record holds the form photos (private storage), the text read from them, the flags,
--      per-flag verification, the MR safety sign-off and the capture audit trail.

-- New permission: capture a paper form with SafeScreen (radiographers, nurses, MR safety, supervisor).
INSERT INTO permissions (code, module, description, is_sensitive)
VALUES ('safescreen.capture', 'MRI Safety', 'Capture and screen paper MRI safety forms with SafeScreen', false)
ON CONFLICT (code) DO NOTHING;
-- On an existing database grant it to the clinical roles (a fresh database gets it from the seed).
INSERT INTO role_permissions (role_id, permission_code)
SELECT id, 'safescreen.capture' FROM roles WHERE code IN ('SUPERVISOR','RADIOGRAPHER','NURSE','MR_SAFETY')
ON CONFLICT DO NOTHING;

CREATE TABLE safescreen_records (
  id              text PRIMARY KEY CHECK (id ~ '^SS-[0-9]{6}-[A-Z0-9]{4,10}$'),
  hospital_id     uuid NOT NULL REFERENCES hospitals(id),
  accession_no    text NOT NULL CHECK (length(accession_no) BETWEEN 1 AND 60),
  appointment_id  uuid REFERENCES appointments(id) ON DELETE SET NULL,
  patient_age     int CHECK (patient_age BETWEEN 0 AND 130),
  patient_sex     text CHECK (patient_sex IN ('F','M')),
  exam            text,
  contrast        boolean NOT NULL DEFAULT false,
  scanner         text,
  status          text NOT NULL CHECK (status IN ('pending','screened','approved','conditional','hold','rejected')),
  overall         text CHECK (overall IN ('stop','review','caution','clear')),
  counts          jsonb,
  flags           jsonb NOT NULL DEFAULT '[]',
  lines           jsonb NOT NULL DEFAULT '[]',
  verified        jsonb NOT NULL DEFAULT '{}',
  page_count      int NOT NULL DEFAULT 0,
  captured_by     uuid NOT NULL REFERENCES users(id),
  captured_at     timestamptz NOT NULL,
  screened_by     uuid REFERENCES users(id),
  screened_at     timestamptz,
  decision        text CHECK (decision IN ('approved','conditional','hold','rejected')),
  signoff         jsonb,
  signed_by       uuid REFERENCES users(id),
  signed_at       timestamptz,
  device_audit    jsonb NOT NULL DEFAULT '[]',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX safescreen_records_captured_idx ON safescreen_records (captured_at DESC);
CREATE INDEX safescreen_records_status_idx ON safescreen_records (status);
CREATE INDEX safescreen_records_accession_idx ON safescreen_records (lower(accession_no));
CREATE INDEX safescreen_records_captured_by_idx ON safescreen_records (captured_by);

CREATE TABLE safescreen_pages (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id    text NOT NULL REFERENCES safescreen_records(id) ON DELETE CASCADE,
  page_no      int NOT NULL CHECK (page_no BETWEEN 1 AND 20),
  stored_name  text NOT NULL UNIQUE,
  size_bytes   int NOT NULL,
  sha256       text NOT NULL,
  quality      jsonb,
  label        text,
  uploaded_by  uuid REFERENCES users(id),
  uploaded_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (record_id, page_no)
);

-- Per-user key that encrypts forms waiting on a phone for upload (handed out only to a signed-in user).
CREATE TABLE safescreen_device_keys (
  user_id     uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  key         text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
