# MRI SafeScreen – The Bank Hospital

A phone/tablet web app for MR safety screening: **camera → save → read → flag → MRSO sign-off → archive**.

## What it does
1. **Capture** – photograph each page of any screening form (or upload a scan). Quality check warns on blur, darkness and glare; auto-clean crops and boosts contrast.
2. **Read** – on-device OCR (Tesseract, bundled in `vendor/`, works offline), or optional AI vision reader (Claude) for handwriting. Hard-to-read lines are highlighted and editable.
3. **Screen** – form-agnostic rules engine (`engine.js`) maps any wording to safety concepts and tiers: **Stop / MRSO review / Caution / Form gap**. It reads tick boxes, free text and device brand names. Unclear answers escalate – it never clears a patient. Essential questions missing from a form are flagged.
4. **MRSO sign-off** – per-flag verification, decision (approve / conditional with SAR, B1+rms, spatial gradient limits / hold / do not scan), notes, signature.
5. **Archive** – records stored encrypted on the device (AES-256-GCM, key from the unit PIN), printable flag sheet / PDF, JSON export and CSV audit log.

## Inside the MRI Suite (connected mode)
Served by the MRI Suite at `/safescreen/` (menu: **SafeScreen – Capture Form**). Staff use their MRI Suite login; no unit PIN.
- Every form uploads to the MRI Suite database (`safescreen_records`, migration `007_safescreen.sql`); photos go to the private storage bucket.
- Offline: records wait in an encrypted outbox on the device and upload automatically when the connection returns.
- Radiographers and nurses capture (`safescreen.capture`) and send forms to the MRSO. Only staff with `safety.clear` sign off. Signed records are final.
- Supervisors and MRSOs see every record at **SafeScreen Records** (`/safescreen-records`), filtered by staff member, role, date and status, with photos, flags and audit trail.

## Run on its own
Any static web server (camera needs HTTPS or localhost). Outside the MRI Suite it runs standalone with a unit PIN and stores records only on the device:
```bash
cd apps/mri-suite/public/safescreen && python3 -m http.server 8080
```
Open http://localhost:8080 and press **Try a sample form** for a demo.

## Safety & data
- Decision support only; the MRSO / radiologist makes the final decision. Verify implants on MRIsafety.com or the manufacturer IFU.
- The AI reader sends page images to Anthropic – enable only with a data-processing agreement (Ghana Data Protection Act, 2012) and keep patient names off the page.
- Validate against past forms and MRSO decisions before clinical use; target ~100% sensitivity on Stop items.
