# User guide

Sign in with your username and password. You are signed out automatically after a period of
inactivity (default 30 minutes; a warning appears 1 minute before). Use the key icon (top right)
to change your password. The bell shows live alerts; the search box finds patients, accession
numbers, staff, implants and incidents (limited to what your role may see).

Status colours are consistent everywhere: Confirmed (blue), Arrived (cyan), Waiting (amber),
Safety pending (orange), In preparation (violet), Cleared (green), Scanning (indigo), Awaiting
PACS (sky), Completed (dark green), Incomplete (rose), Cancelled (grey), No-show, Delayed (red).

## Receptionist
1. **Booking (no registration step)** – *New MRI appointment*: type the patient name, age, sex and phone number (required); the patient number is optional. With a number, an existing record is reused (a different name/age is rejected). Without one, an MRI number (MRI-…) is given, and the patient is recognised again by phone + name + age. Then fill *Before the appointment*: requested by / on behalf of (your own name is recorded automatically), preparation instructions given, renal function test (required as Pending or Ready for contrast exams; Ready needs the result), and whether the patient has an implant (type required if Yes).
   - **Several parts in one visit** – tick every requested examination (e.g. Brain + Cervical spine); the first ticked is the main one. Body regions and duration fill in automatically and can be changed.
   - **Contrast** – tick *Contrast required* only when contrast is planned; the renal function test fields then appear. Without it, no contrast fields are shown.
2. **Appointment Scheduling** – *New MRI appointment*, or click an empty slot in the Day view. Choosing the examination fills duration, region and contrast defaults. Conflicts and out-of-hours routine bookings are rejected with an explanation. Use *Edit* or *Quick reschedule* on the appointment page; cancellations need a reason.
3. **Reminder calls (the day before)** – while any patient booked for tomorrow has not been called, staff who make reminder calls (reception, radiographers) see an amber **Reminder calls due** banner on every page and an entry in the notification bell. *Open reminder list* goes to the list on the Appointments page, with **Call**, **WhatsApp** and **Instructions** buttons for each patient. Tomorrow's appointment pages also show a *Reminder call due* box. Type the outcome (e.g. "confirmed", "no answer – try again") and click **Log call**; the patient leaves the list and the reminder is saved on the appointment. Automatic SMS is not connected.
4. **Patient Arrival** – confirm two identifiers, tick *ID verified*, *Record arrival*. The patient then appears on the worklist and waiting time starts. Mark no-shows after the slot time.

## MRI Radiographer
- **Worklist / Command Centre** – each row shows the next step. Open the patient to work through the stages.
- **Safety screening (Stage 3)** – the patient fills in and signs the paper *MRI Safety Questionnaire & Consent* on arrival (print it from **MRI Documents & Forms**). Check it, tick *Safety questionnaire completed, signed and checked*, then press **Yes – cleared for MRI** or **No – not cleared** (a reason is required). Clearing is blocked while a declared implant is not yet confirmed ready. *Not cleared* blocks scanning.
- **Implant checklist** – on the appointment page: implant type, MR status, verified, compatible with the 1.5T scanner. Only MR safety personnel / Supervisor can tick *Ready to proceed*; until then scanning is locked.
- **Implants** – if declared, use *Register implant/device* from the screening section. Record only documented information; leave the class *Unknown* if not documented.
- **Scanning (Stage 5)** – *Start scan* (choose the radiographer; only possible when cleared and prepared, and the scanner is available). *End scan* asks **Examination complete? Yes / No** – No needs a reason.
- **Completion (Stage 6)** – after sending the images, answer **Have the images been sent to PACS? → Yes** to complete the examination. The separate PACS page is still available for recording failed uploads.
- Also: QC recording, cleaning checklists, maintenance/breakdown logging, incident reporting.

## MRI Nurse
- **Patient Preparation (Stage 4)** – once the patient has changed and removed all metal, press **Yes – ready for scan** (or *Not yet* with a note). Special examinations use the paper procedure checklist from **MRI Documents & Forms**. For contrast examinations the renal test result is shown on the card.
- **Contrast administration** (on the patient page) – choose an in-date batch, dose, route, time and administering staff. Reactions or extravasation automatically raise an incident. Stock is deducted automatically.
- **Contrast Media** – receive stock (batch, expiry, quantity), adjust/dispose with a reason; low-stock and expiry alerts appear automatically.

## Authorised MR Safety Personnel
- **MRI Safety Screening** queue shows screenings awaiting a decision and pending implant assessments.
- For each device, record an **exam-specific assessment**: for MR Conditional devices compare every labelled condition with the scanner/examination; record conditions to apply. Unknown or unverified devices can only proceed with a documented risk–benefit justification. MR Unsafe devices cannot proceed.
- **Implant Registry** – verification worklist, escalations, conditional/unsafe/unknown lists; record verifications (checklist + document source/title/revision/reference) and upload implant cards or manufacturer documents (PDF/PNG/JPEG).
- **Implant database** – reference entries are *user-entered* until you mark them *manufacturer-verified* against cited documentation; edits create new versions.

## Appointment audit trail (Supervisor, System Administrator)
Nothing needs to be done to record it – every booking, edit, reschedule, reminder, arrival, status
change and cancellation is saved automatically with the user, role, time and exact before/after
values. See it at the bottom of any appointment page, or under **Patient Management → Appointment
Audit Trail** to search by date, user or accession/MRN and export to Excel or PDF. Entries cannot
be edited or deleted; changes made outside the system appear as *Unattributed*.

## MRI Supervisor
Everything above plus: Executive Dashboard, analytics, reports, QC and cleaning verification,
return-to-service authorisation, protocol and preparation-protocol approval, leave approval,
duty roster, staff records, incident investigation and closure.
- **Protocol Library** – seeded protocols are draft templates (sequence names only). Enter parameters from the scanner, submit, approve. Editing an approved protocol creates a new draft version; compare versions side by side.
- **Reports** – PDF and Excel exports for the month or any period; every export is logged.

## Hospital Management
Executive Dashboard, analytics and report exports with aggregate data only (no patient identifiers).

## Radiology Manager
Executive Dashboard and Command Centre, analytics and report exports, appointment calendar and audit trail,
staff records, duty roster and leave approval, incident investigation and closure, MRI documents & forms
(add and edit), survey results, read-only QC, maintenance, cleaning, protocols, contrast and PACS, and the
audit log. Cannot edit patient records, book appointments, screen, clear, scan or give contrast.

## System Administrator
User accounts (create, deactivate, unlock, revoke sessions, issue one-time reset links), roles &
permissions, system settings (operating hours, thresholds, scanners, examination types,
integration status) and the audit log. No clinical access by default.

## Contrast during the scan
Contrast is documented in *Contrast administration* on the appointment page, during or after the scan (up to 48 hours). If contrast was not planned but becomes necessary, press *Contrast needed – document it*. Preparation no longer waits for an eGFR or cannula.

## Patient satisfaction survey
- **Survey QR Code & Link** (all clinical/reception staff): print the poster for the waiting area, or send the link by SMS/WhatsApp. Patients need no account; responses are anonymous.
- **Patient Satisfaction Survey** (Supervisor, Hospital Management): overall rating, % agreement per statement and domain, Net Promoter Score, monthly trend, comments; Excel/PDF export.
- The questionnaire is a **draft** built on the domains of international patient-experience surveys. Pilot it with patients before using results for formal targets.

## Patient preparation instructions
- While booking, the preparation for the selected examinations is shown and the *Preparation note* is filled automatically.
- On the appointment page, **Patient instructions** opens a printable sheet (arrival time, exam-specific, contrast and general instructions) and an SMS / WhatsApp message to send from your phone.
- **Patient Preparation → Patient instructions**: the Supervisor edits and approves the wording. The starting text follows common MRI practice and is marked *Draft* until approved; any edit returns it to draft.

## MRI Documents & Forms
*Departmental Operations → MRI Documents & Forms.* All staff with clinical access can view and print; the MRI Supervisor and MR safety personnel can add and change documents.
- **Library** – the safety questionnaire & consent, the contrast & drug administration record, and procedure checklists (MR enterography, defecography, cardiac). Each card has **Preview**, **PDF** and **Word**.
- **Print** – open *Preview* and press *Print*, or download the PDF. Download *Word* to edit a copy locally.
- **Add a document** – *New document* → either **Create a printable form** (type it in; the preview updates as you type) or **Upload PDF / Word** (an existing .pdf or .docx file, up to the upload limit).
- **Writing a form** – each line starts with a symbol: `#` heading, `_` fill-in boxes (separate with `|`), `?` Yes/No question (indent two spaces for a sub-question), `[]` tick boxes, `-` bullet, `>` highlighted note, `=` signature lines, `||` table (end with `*6` for 6 rows), `---` space. The help box under the editor shows examples.
- **Changes** – *Edit* a form and raise the version number when the content changes. *Archive* hides a document from staff; supervisors can show archived documents and restore them.
