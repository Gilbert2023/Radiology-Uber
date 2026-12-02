import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, actor, testScanner, examType, newPatient, nextOperatingDay, nowSlot, q, one } from "./helpers";
import * as wf from "../src/server/services/workflow";
import { createImplant, recordVerification } from "../src/server/services/implants";
import { DomainError, ForbiddenError } from "../src/server/errors";
import { SCREENING_QUESTIONS } from "../src/lib/constants";
import { ageFromDob } from "../src/lib/time";

before(setup);
after(teardown);

const allNo = (): Record<string, { answer: any; details: string | null }> => Object.fromEntries(SCREENING_QUESTIONS.map((qq) => [qq.key, { answer: "NO", details: null }]));
const base = (patientId: string, examTypeId: string, scannerId: string, date: string, time: string, extra: Record<string, unknown> = {}) => ({
  patientId, examTypeId, scannerId, date, time, clinicalIndication: "Test indication", referringDoctor: "Dr Test", referringDepartment: "Neurology",
  priority: "ROUTINE", patientType: "OUTPATIENT", contrast: false, ...extra,
});
async function rejects(p: Promise<unknown>, re: RegExp, cls: any = DomainError) {
  await assert.rejects(p, (e: any) => { assert.ok(e instanceof cls, `expected ${cls.name}, got ${e?.constructor?.name}: ${e?.message}`); assert.match(e.message, re); return true; });
}

describe("Stage 1 – booking rules", () => {
  test("creates appointment, worklist entry and BOOKED event; prevents double booking", async () => {
    const rec = await actor("receptionist1");
    const sc = await testScanner("TEST booking");
    const ex = await examType("BRAIN");
    const p1 = await newPatient(), p2 = await newPatient();
    const day = nextOperatingDay();
    const a = await wf.createAppointment(rec, base(p1.id, ex.id, sc.id, day, "09:00") as any);
    assert.equal(a.status, "BOOKED");
    assert.match(a.accession_no, /^MR\d{8}$/);
    const ev = await q(`SELECT event FROM workflow_events WHERE appointment_id=$1`, [a.id]);
    assert.deepEqual(ev.map((e) => e.event), ["BOOKED"]);
    await rejects(wf.createAppointment(rec, base(p2.id, ex.id, sc.id, day, "09:15") as any), /Scheduling conflict/);
    await rejects(wf.createAppointment(rec, base(p1.id, ex.id, (await testScanner("TEST booking 2")).id, day, "09:10") as any), /overlapping appointment/);
    const b = await wf.createAppointment(rec, base(p2.id, ex.id, sc.id, day, "09:30") as any); // back-to-back is allowed
    assert.ok(b.id);
  });
  test("24/7 unit: routine bookings at any hour; restricted hours still enforced if configured", async () => {
    const rec = await actor("receptionist1");
    const sc = await testScanner("TEST hours");
    const ex = await examType("BRAIN");
    const day = nextOperatingDay();
    const night = await wf.createAppointment(rec, base((await newPatient()).id, ex.id, sc.id, day, "02:00") as any);
    assert.equal(night.priority, "ROUTINE", "routine booking at 02:00 accepted in a 24/7 unit");
    await wf.createAppointment(rec, base((await newPatient()).id, ex.id, sc.id, day, "23:45") as any); // crosses midnight
    const saved = (await one(`SELECT value FROM settings WHERE key='operatingHours'`)).value;
    try {
      const restricted = Object.fromEntries(Object.keys(saved).map((d) => [d, { open: "08:00", close: "17:00" }]));
      await q(`UPDATE settings SET value=$1 WHERE key='operatingHours'`, [JSON.stringify(restricted)]);
      await rejects(wf.createAppointment(rec, base((await newPatient()).id, ex.id, sc.id, day, "21:00") as any), /operating hours/);
      const e = await wf.createAppointment(rec, base((await newPatient()).id, ex.id, sc.id, day, "21:00", { priority: "EMERGENCY" }) as any);
      assert.equal(e.priority, "EMERGENCY");
    } finally {
      await q(`UPDATE settings SET value=$1 WHERE key='operatingHours'`, [JSON.stringify(saved)]);
    }
  });
  test("reschedule records event and count; cancel requires reason; no-show only after slot time", async () => {
    const rec = await actor("receptionist1");
    const sc = await testScanner("TEST resched");
    const ex = await examType("KNEE");
    const day = nextOperatingDay();
    const a = await wf.createAppointment(rec, base((await newPatient()).id, ex.id, sc.id, day, "10:00") as any);
    await wf.rescheduleAppointment(rec, a.id, { date: day, time: "11:00", reason: "Patient request" });
    const r = await one(`SELECT reschedule_count FROM appointments WHERE id=$1`, [a.id]);
    assert.equal(r.reschedule_count, 1);
    await rejects(wf.markNoShow(rec, a.id), /after the appointment time/);
    await rejects(wf.cancelAppointment(rec, a.id, ""), /reason is required/);
    await wf.cancelAppointment(rec, a.id, "Patient request");
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "CANCELLED");
    // the slot is free again after cancellation
    await wf.createAppointment(rec, base((await newPatient()).id, ex.id, sc.id, day, "11:00") as any);
  });
  test("management and nurses cannot book", async () => {
    const sc = await testScanner("TEST perms");
    const ex = await examType("BRAIN");
    await rejects(wf.createAppointment(await actor("manager"), base((await newPatient()).id, ex.id, sc.id, nextOperatingDay(), "12:00") as any), /Permission required/, ForbiddenError);
    await rejects(wf.createAppointment(await actor("nurse1"), base((await newPatient()).id, ex.id, sc.id, nextOperatingDay(), "12:00") as any), /Permission required/, ForbiddenError);
  });
});

async function arrivedToday(scannerName: string, patientOverrides?: { sex: string; dob: string }, examCode = "BRAIN", contrast = false) {
  const rec = await actor("receptionist1");
  const sc = await testScanner(scannerName);
  const ex = await examType(examCode);
  const p = await newPatient(patientOverrides?.sex, patientOverrides?.dob);
  const s = nowSlot(-5);
  const a = await wf.createAppointment(rec, base(p.id, ex.id, sc.id, s.date, s.time, { priority: "EMERGENCY", contrast, ...(contrast ? { renalTestStatus: "PENDING" } : {}) }) as any);
  await rejects(wf.recordArrival(rec, a.id, { identityVerified: "", identityMethod: "Name + DOB" }), /identity must be verified/);
  await wf.recordArrival(rec, a.id, { identityVerified: "on", identityMethod: "Name + DOB + MRN" });
  return { a, p, sc, rec };
}

describe("Stages 2–7 – full happy path", () => {
  test("arrival → screening → preparation → scan → PACS → completion", async () => {
    const { a, sc } = await arrivedToday("TEST happy");
    const rad = await actor("radiographer1"), nurse = await actor("nurse1"), sup = await actor("supervisor");
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "ARRIVED");
    await rejects(wf.saveScreening(await actor("receptionist1"), a.id, { answers: allNo(), pregnancyStatus: "NOT_APPLICABLE" } as any), /screening.record/, ForbiddenError);
    await wf.saveScreening(rad, a.id, { answers: allNo(), pregnancyStatus: "NOT_APPLICABLE" } as any);
    let row = await one(`SELECT status, screening_status FROM appointments WHERE id=$1`, [a.id]);
    assert.deepEqual([row.status, row.screening_status], ["SCREENING", "PENDING"]);
    await wf.decideScreening(rad, a.id, { decision: "CLEAR", notes: "" }); // routine clearance by radiographer
    row = await one(`SELECT status, screening_status FROM appointments WHERE id=$1`, [a.id]);
    assert.deepEqual([row.status, row.screening_status], ["PREPARATION", "CLEAR"]);
    await rejects(wf.startScan(rad, a.id, {}), /preparation is not complete/);
    await rejects(wf.savePreparation(nurse, a.id, { complete: "1", metalRemoved: "on" } as any), /Preparation incomplete.*MRI-safe clothing/);
    await wf.savePreparation(nurse, a.id, { complete: "1", metalRemoved: "on", gownChanged: "on", checklist: { procedure_explained: true, hearing_protection: true } } as any);
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "CLEARED");
    await rejects(wf.startScan(nurse, a.id, {}), /scanning.perform/, ForbiddenError);
    await wf.startScan(rad, a.id, {});
    assert.equal((await one(`SELECT status FROM scanners WHERE id=$1`, [sc.id])).status, "IN_USE");
    await rejects(wf.endScan(rad, a.id, { completionStatus: "INCOMPLETE" } as any), /reason is required/);
    await wf.endScan(rad, a.id, { completionStatus: "COMPLETE", repeatSequences: "1" } as any);
    row = await one(`SELECT a.status, s.status AS sc FROM appointments a JOIN scanners s ON s.id=a.scanner_id WHERE a.id=$1`, [a.id]);
    assert.deepEqual([row.status, row.sc], ["SCANNED", "AVAILABLE"]);
    const up = await one(`SELECT * FROM pacs_uploads WHERE appointment_id=$1`, [a.id]);
    assert.equal(up.status, "PENDING_UPLOAD");
    await rejects(wf.confirmPacsUpload(rad, up.id), /Only a successful upload/);
    await rejects(wf.updatePacsStatus(rad, up.id, { status: "UPLOAD_FAILED" } as any), /failure reason/);
    await wf.updatePacsStatus(rad, up.id, { status: "UPLOAD_FAILED", failureReason: "Network timeout" } as any);
    await wf.updatePacsStatus(rad, up.id, { status: "UPLOADING", correctiveAction: "Re-sent" } as any);
    await wf.updatePacsStatus(rad, up.id, { status: "SUCCESSFULLY_UPLOADED", imageCount: "500" } as any);
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "SCANNED", "success alone must not complete the exam");
    const r = await wf.confirmPacsUpload(rad, up.id, "Visible in PACS");
    assert.equal(r.completed, true);
    row = await one(`SELECT status, completed_at FROM appointments WHERE id=$1`, [a.id]);
    assert.equal(row.status, "COMPLETED"); assert.ok(row.completed_at);
    const u2 = await one(`SELECT attempts, verification_status FROM pacs_uploads WHERE id=$1`, [up.id]);
    assert.equal(u2.attempts, 2); assert.equal(u2.verification_status, "VERIFIED");
    // Re-opening a confirmed upload returns the exam to an exception state.
    await wf.updatePacsStatus(sup, up.id, { status: "REQUIRES_INVESTIGATION", note: "Series missing" } as any);
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "SCANNED");
    const events = (await q(`SELECT event FROM workflow_events WHERE appointment_id=$1 ORDER BY at, id`, [a.id])).map((e) => e.event);
    for (const e of ["BOOKED", "ARRIVED", "SCREENING_RECORDED", "SAFETY_CLEARED", "PREPARATION_COMPLETE", "CLEARED_FOR_SCANNING", "SCAN_STARTED", "SCAN_COMPLETED", "PACS_UPLOAD_FAILED", "EXAMINATION_COMPLETED", "COMPLETION_REVOKED"]) assert.ok(events.includes(e), `missing event ${e}`);
  });
  test("invalid PACS transitions are rejected and incomplete scans never complete", async () => {
    const { a } = await arrivedToday("TEST incomplete");
    const rad = await actor("radiographer1"), nurse = await actor("nurse1");
    await wf.saveScreening(rad, a.id, { answers: allNo(), pregnancyStatus: "NOT_APPLICABLE" } as any);
    await wf.decideScreening(rad, a.id, { decision: "CLEAR", notes: "" });
    await wf.savePreparation(nurse, a.id, { complete: "1", metalRemoved: "on", gownChanged: "on", checklist: { procedure_explained: true, hearing_protection: true } } as any);
    await wf.startScan(rad, a.id, {});
    await wf.endScan(rad, a.id, { completionStatus: "INCOMPLETE", incompleteReason: "Claustrophobia" } as any);
    const up = await one(`SELECT * FROM pacs_uploads WHERE appointment_id=$1`, [a.id]);
    await rejects(wf.updatePacsStatus(rad, up.id, { status: "PENDING_UPLOAD" } as any), /unchanged/);
    await wf.updatePacsStatus(rad, up.id, { status: "SUCCESSFULLY_UPLOADED" } as any);
    const r = await wf.confirmPacsUpload(rad, up.id);
    assert.equal(r.completed, false);
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "INCOMPLETE");
  });
});

describe("MRI safety blocks", () => {
  test("positive answers need MR safety personnel; implants block until assessed; previous assessments are not reused", async () => {
    const { a, p } = await arrivedToday("TEST safety");
    const rad = await actor("radiographer1"), mrso = await actor("mrso");
    const answers = allNo();
    answers.pacemaker = { answer: "YES" as any, details: null };
    await rejects(wf.saveScreening(rad, a.id, { answers, pregnancyStatus: "NOT_APPLICABLE" } as any), /Details are required/);
    answers.pacemaker.details = "Pacemaker 2019";
    await wf.saveScreening(rad, a.id, { answers, pregnancyStatus: "NOT_APPLICABLE" } as any);
    let ev = await wf.evaluateClearance(undefined, a.id);
    assert.equal(ev.routineEligible, false);
    assert.ok(ev.blockers.some((b) => /no implant record exists/.test(b)));
    await rejects(wf.decideScreening(rad, a.id, { decision: "CLEAR", notes: "" }), /Cannot clear/);
    await rejects(wf.startScan(rad, a.id, {}), /not CLEAR/);
    const cat = await one(`SELECT id FROM implant_categories WHERE name='Pacemaker'`);
    await rejects(createImplant(rad, { patientId: p.id, categoryId: cat.id, deviceName: "PPM", materials: ["UNKNOWN", "TITANIUM"], safetyClass: "UNKNOWN", conditions: {} } as any), /cannot be combined/);
    await rejects(createImplant(rad, { patientId: p.id, categoryId: cat.id, deviceName: "PPM", materials: ["TITANIUM"], safetyClass: "MR_CONDITIONAL", conditions: {} } as any), /manufacturer-approved conditions/);
    const imp = await createImplant(rad, { patientId: p.id, categoryId: cat.id, deviceName: "Permanent pacemaker", materials: ["UNKNOWN"], safetyClass: "UNKNOWN", conditions: {} } as any);
    const asmt = await one(`SELECT * FROM implant_assessments WHERE implant_id=$1 AND appointment_id=$2`, [imp.id, a.id]);
    assert.equal(asmt.decision, "PENDING", "an implant registered during an active exam needs an exam-specific assessment");
    ev = await wf.evaluateClearance(undefined, a.id);
    assert.ok(ev.blockers.some((b) => /assessment pending/.test(b)));
    await rejects(wf.assessImplant(rad, asmt.id, { decision: "PROCEED" } as any), /implants.assess/, ForbiddenError);
    await rejects(wf.assessImplant(mrso, asmt.id, { decision: "PROCEED", notes: "ok" } as any), /risk–benefit justification/);
    await wf.assessImplant(mrso, asmt.id, { decision: "DO_NOT_SCAN", notes: "Unknown pacemaker – cardiology to identify device" } as any);
    await rejects(wf.decideScreening(mrso, a.id, { decision: "CLEAR", notes: "Trying to clear" }), /DO NOT SCAN/);
    await wf.decideScreening(rad, a.id, { decision: "NOT_CLEARED", notes: "Unidentified pacemaker" });
    await rejects(wf.startScan(rad, a.id, {}), /not CLEAR/);
    // MR Unsafe device can never "proceed"
    await q(`UPDATE patient_implants SET safety_class='MR_UNSAFE' WHERE id=$1`, [imp.id]);
    await rejects(wf.assessImplant(mrso, asmt.id, { decision: "PROCEED", notes: "x".repeat(40) } as any), /MR Unsafe/);
  });
  test("conditional device: comparison required, mismatch blocks, authorised clearance then works", async () => {
    const { a, p } = await arrivedToday("TEST conditional");
    const rad = await actor("radiographer1"), mrso = await actor("mrso"), nurse = await actor("nurse1");
    const cat = await one(`SELECT id FROM implant_categories WHERE name='Hip prosthesis'`);
    const imp = await createImplant(rad, { patientId: p.id, categoryId: cat.id, deviceName: "THR", manufacturer: "X", modelName: "Y", materials: ["TITANIUM_ALLOY"], safetyClass: "MR_CONDITIONAL", conditions: { field_strength: "1.5 T and 3 T" } } as any);
    await rejects(recordVerification(mrso, imp.id, { status: "VERIFIED", checklist: { identity_confirmed: true } } as any), /Cannot mark VERIFIED/);
    await recordVerification(mrso, imp.id, { status: "VERIFIED", checklist: { identity_confirmed: true, manufacturer_docs_reviewed: true, model_serial_confirmed: true, safety_docs_reviewed: true, restrictions_checked: true }, docSource: "Implant card", docTitle: "IFU", docReference: "REF1" } as any);
    const answers = allNo(); answers.ortho_implant = { answer: "YES" as any, details: "Right THR" };
    await wf.saveScreening(rad, a.id, { answers, pregnancyStatus: "NOT_APPLICABLE" } as any);
    const asmt = await one(`SELECT id FROM implant_assessments WHERE implant_id=$1 AND appointment_id=$2`, [imp.id, a.id]);
    await rejects(wf.assessImplant(mrso, asmt.id, { decision: "PROCEED" } as any), /Proceed with conditions/);
    await rejects(wf.assessImplant(mrso, asmt.id, { decision: "PROCEED_WITH_CONDITIONS", comparison: { field_strength: "MET" } } as any), /Compare every condition/);
    const allMet = { field_strength: "MET", spatial_gradient: "MET", sar_b1: "MET", slew_rate: "NOT_APPLICABLE", region_positioning: "MET", waiting_period: "MET", device_mode: "NOT_APPLICABLE", monitoring: "NOT_APPLICABLE" };
    await rejects(wf.assessImplant(mrso, asmt.id, { decision: "PROCEED_WITH_CONDITIONS", comparison: { ...allMet, sar_b1: "NOT_MET" }, conditionsApplied: "NOM" } as any), /mismatch/);
    await wf.assessImplant(mrso, asmt.id, { decision: "PROCEED_WITH_CONDITIONS", comparison: allMet, conditionsApplied: "Normal operating mode" } as any);
    await rejects(wf.decideScreening(rad, a.id, { decision: "CLEAR", notes: "" }), /authorised MR safety personnel/, ForbiddenError);
    await rejects(wf.decideScreening(mrso, a.id, { decision: "CLEAR", notes: "" }), /rationale/);
    await wf.decideScreening(mrso, a.id, { decision: "CLEAR", notes: "Conditions met for 1.5T; NOM" });
    // Changing answers after clearance revokes it
    await wf.saveScreening(rad, a.id, { answers: { ...answers, claustrophobia: { answer: "YES", details: "mild" } }, pregnancyStatus: "NOT_APPLICABLE" } as any);
    assert.equal((await one(`SELECT screening_status FROM appointments WHERE id=$1`, [a.id])).screening_status, "PENDING");
    await wf.decideScreening(mrso, a.id, { decision: "CLEAR", notes: "Re-reviewed; mild claustrophobia only" });
    await wf.savePreparation(nurse, a.id, { complete: "1", metalRemoved: "on", gownChanged: "on", checklist: { procedure_explained: true, hearing_protection: true } } as any);
    await wf.startScan(rad, a.id, {});
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "SCANNING");
    // A subsequent examination does not inherit this assessment.
    await wf.endScan(rad, a.id, { completionStatus: "COMPLETE" } as any);
    const rec = await actor("receptionist1");
    const s2 = await wf.createAppointment(rec, base(p.id, (await examType("KNEE")).id, (await testScanner("TEST conditional 2")).id, nextOperatingDay(), "08:00") as any);
    const n = await one(`SELECT count(*)::int AS n FROM implant_assessments WHERE appointment_id=$1`, [s2.id]);
    assert.equal(n.n, 0, "no assessment is carried over to a new examination");
  });
  test("pregnancy status is required for women of child-bearing age", async () => {
    const { a } = await arrivedToday("TEST pregnancy", { sex: "FEMALE", dob: "1995-01-01" });
    const rad = await actor("radiographer1");
    await wf.saveScreening(rad, a.id, { answers: allNo(), pregnancyStatus: "" } as any);
    const ev = await wf.evaluateClearance(undefined, a.id);
    assert.ok(ev.blockers.some((b) => /Pregnancy status/.test(b)));
    await wf.saveScreening(rad, a.id, { answers: allNo(), pregnancyStatus: "POSSIBLY_PREGNANT" } as any);
    await rejects(wf.decideScreening(rad, a.id, { decision: "CLEAR", notes: "" }), /authorised MR safety personnel/, ForbiddenError);
  });
  test("contrast exams: preparation does not wait for eGFR or a cannula (given during the scan)", async () => {
    const { a } = await arrivedToday("TEST contrast prep", undefined, "BRAINC", true);
    const rad = await actor("radiographer1"), nurse = await actor("nurse1");
    await wf.saveScreening(rad, a.id, { answers: allNo(), pregnancyStatus: "NOT_APPLICABLE" } as any);
    await wf.decideScreening(rad, a.id, { decision: "CLEAR", notes: "" });
    const pp = await one(`SELECT p.checklist FROM exam_types e JOIN prep_protocols p ON p.id=e.prep_protocol_id WHERE e.code='BRAINC'`);
    const checklist = Object.fromEntries(((pp?.checklist ?? []) as any[]).map((c) => [c.key, true]));
    await wf.savePreparation(nurse, a.id, { complete: "1", metalRemoved: "on", gownChanged: "on", fastingConfirmed: "on", checklist } as any);
    assert.equal((await one(`SELECT prep_status FROM appointments WHERE id=$1`, [a.id])).prep_status, "COMPLETE");
  });
});

describe("Automatic appointment audit trail", () => {
  test("every entry and change is saved with the user, time and field-level differences", async () => {
    const rec = await actor("receptionist1"), rec2 = await actor("receptionist2");
    const sc = await testScanner("TEST audit");
    const ex = await examType("BRAIN");
    const day = nextOperatingDay();
    const a = await wf.createAppointment(rec, base((await newPatient()).id, ex.id, sc.id, day, "10:00") as any);
    let rows = await q(`SELECT * FROM appointment_audit WHERE appointment_id=$1 ORDER BY id`, [a.id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].operation, "CREATED");
    assert.equal(rows[0].changed_by, rec.userId);
    assert.equal(rows[0].changed_by_name, rec.fullName);
    assert.equal(rows[0].changed_by_role, "Receptionist");
    assert.equal(rows[0].snapshot.accession_no, a.accession_no);
    await wf.rescheduleAppointment(rec2, a.id, { date: day, time: "12:00", reason: "Patient request" });
    await wf.recordReminder(rec2, a.id, "Confirmed by phone");
    await wf.cancelAppointment(rec, a.id, "Patient request");
    rows = await q(`SELECT * FROM appointment_audit WHERE appointment_id=$1 ORDER BY id`, [a.id]);
    assert.equal(rows.length, 4);
    const [, resched, reminder, cancel] = rows;
    assert.equal(resched.changed_by, rec2.userId);
    assert.ok(resched.changed_fields.scheduled_start, "time change recorded");
    assert.equal(resched.changed_fields.reschedule_count.from, 0);
    assert.equal(resched.changed_fields.reschedule_count.to, 1);
    assert.ok(!("updated_at" in resched.changed_fields), "noise fields excluded");
    assert.equal(reminder.changed_fields.reminder_note.to, "Confirmed by phone");
    assert.deepEqual(cancel.changed_fields.status, { from: "BOOKED", to: "CANCELLED" });
    assert.equal(cancel.changed_fields.cancel_reason.to, "Patient request");
    assert.equal(cancel.changed_by, rec.userId);
  });
  test("changes outside the application are still captured and flagged as unattributed; trail is append-only", async () => {
    const rec = await actor("receptionist1");
    const a = await wf.createAppointment(rec, base((await newPatient()).id, (await examType("KNEE")).id, (await testScanner("TEST audit 2")).id, nextOperatingDay(), "14:00") as any);
    await q(`UPDATE appointments SET notes='edited directly in SQL' WHERE id=$1`, [a.id]);
    const r = await one(`SELECT * FROM appointment_audit WHERE appointment_id=$1 AND operation='UPDATED'`, [a.id]);
    assert.equal(r.changed_by, null);
    assert.match(r.source, /Direct database change/);
    assert.equal(r.changed_fields.notes.to, "edited directly in SQL");
    await q(`UPDATE appointments SET updated_at=now() WHERE id=$1`, [a.id]);
    assert.equal((await one(`SELECT count(*)::int AS n FROM appointment_audit WHERE appointment_id=$1`, [a.id])).n, 2, "no-op updates are not logged");
    await assert.rejects(q(`UPDATE appointment_audit SET changed_by_name='x' WHERE appointment_id=$1`, [a.id]), /append-only/);
    await assert.rejects(q(`DELETE FROM appointment_audit WHERE appointment_id=$1`, [a.id]), /append-only/);
  });
});

describe("Simple booking (details typed from the main hospital system)", () => {
  const typed = (mrn: string, extra: Record<string, unknown> = {}) => ({ patientName: "Ama Typed Mensah", patientMrn: mrn, patientAge: "41", patientSex: "FEMALE", patientPhone: "024 555 0101", ...extra });

  test("books without prior registration; same patient number reuses the record; a mismatch is rejected", async () => {
    const rec = await actor("receptionist1");
    const sc = await testScanner("TEST simple booking"); const ex = await examType("BRAIN");
    const day = nextOperatingDay(); const mrn = `TYPED-${Date.now()}`;
    const a = await wf.createAppointment(rec, { ...typed(mrn), examTypeId: ex.id, scannerId: sc.id, date: day, time: "10:00", priority: "ROUTINE",
      requestedBy: "Ward 3 nurse", prepInstructionsGiven: "on", prepInstructionsNote: "Remove jewellery" } as any);
    const row = await one(`SELECT a.requested_by, a.prep_instructions_given, a.booked_by, p.mrn, p.full_name FROM appointments a JOIN patients p ON p.id=a.patient_id WHERE a.id=$1`, [a.id]);
    assert.equal(row.mrn, mrn); assert.equal(row.requested_by, "Ward 3 nurse"); assert.equal(row.prep_instructions_given, true); assert.equal(row.booked_by, rec.userId);
    const b = await wf.createAppointment(rec, { ...typed(mrn), examTypeId: ex.id, scannerId: sc.id, date: day, time: "11:00", priority: "ROUTINE" } as any);
    assert.equal(b.patient_id, a.patient_id);
    await rejects(wf.createAppointment(rec, { ...typed(mrn, { patientAge: "60" }), examTypeId: ex.id, scannerId: sc.id, date: day, time: "12:00", priority: "ROUTINE" } as any), /already recorded/i);
    // phone is required; age is required
    await rejects(wf.createAppointment(rec, { ...typed(mrn, { patientPhone: "" }), examTypeId: ex.id, scannerId: sc.id, date: day, time: "13:00", priority: "ROUTINE" } as any), /phone/i);
    await rejects(wf.createAppointment(rec, { ...typed(mrn, { patientPhone: "12345" }), examTypeId: ex.id, scannerId: sc.id, date: day, time: "13:00", priority: "ROUTINE" } as any), /valid phone/i);
    await rejects(wf.createAppointment(rec, { ...typed(mrn, { patientAge: "" }), examTypeId: ex.id, scannerId: sc.id, date: day, time: "13:00", priority: "ROUTINE" } as any), /age/i);
  });

  test("age instead of date of birth; patient number optional (local MRI number, reuse by phone)", async () => {
    const rec = await actor("receptionist1");
    const sc = await testScanner("TEST no number"); const ex = await examType("KNEE"); const day = nextOperatingDay();
    const phone = `020 ${String(Date.now()).slice(-7)}`;
    const base = { patientName: "Kwame No-Number", patientAge: "35", patientSex: "MALE", patientPhone: phone, examTypeId: ex.id, scannerId: sc.id, date: day, priority: "ROUTINE" };
    const a = await wf.createAppointment(rec, { ...base, time: "08:00" } as any);
    const p = await one(`SELECT p.* , p.dob::text AS d FROM patients p JOIN appointments a ON a.patient_id=p.id WHERE a.id=$1`, [a.id]);
    assert.match(p.mrn, /^MRI-\d{6}$/); assert.equal(p.mrn_is_local, true); assert.equal(p.dob_estimated, true);
    assert.equal(ageFromDob(p.d), 35);
    // same phone (in +233 form) + same name + same age → same patient
    const b = await wf.createAppointment(rec, { ...base, patientPhone: "+233 " + phone.slice(1), time: "09:00" } as any);
    assert.equal(b.patient_id, a.patient_id);
    // same phone but a different person (name) → new patient
    const c = await wf.createAppointment(rec, { ...base, patientName: "Akosua Other", patientSex: "FEMALE", patientAge: "8", time: "10:00" } as any);
    assert.notEqual(c.patient_id, a.patient_id);
  });

  test("several examinations and body regions in one appointment", async () => {
    const rec = await actor("receptionist1");
    const sc = await testScanner("TEST multi exam"); const day = nextOperatingDay();
    const brain = await examType("BRAIN"), csp = await examType("CSP"), lsp = await examType("LSP");
    const a = await wf.createAppointment(rec, { patientId: (await newPatient()).id, examTypeIds: [brain.id, csp.id, lsp.id], scannerId: sc.id, date: day, time: "14:00", priority: "ROUTINE" } as any);
    const row = await one(`SELECT exam_type_id, additional_exam_type_ids, body_region, body_regions, exam_label(exam_type_id, additional_exam_type_ids) AS label,
      extract(epoch FROM scheduled_end - scheduled_start)/60 AS mins FROM appointments WHERE id=$1`, [a.id]);
    assert.equal(row.exam_type_id, brain.id); assert.deepEqual(row.additional_exam_type_ids, [csp.id, lsp.id]);
    assert.deepEqual(row.body_regions, ["BRAIN", "SPINE"]); assert.equal(row.body_region, "BRAIN");
    assert.equal(Number(row.mins), brain.default_duration_min + csp.default_duration_min + lsp.default_duration_min);
    assert.match(row.label, new RegExp(`${brain.name} \\+ ${csp.name} \\+ ${lsp.name}`.replace(/[()]/g, ".")));
    const b = await wf.createAppointment(rec, { patientId: (await newPatient()).id, examTypeIds: [brain.id, csp.id], bodyRegions: ["BRAIN", "HEAD_NECK", "SPINE"], scannerId: sc.id, date: day, time: "16:00", priority: "ROUTINE" } as any);
    assert.deepEqual((await one(`SELECT body_regions FROM appointments WHERE id=$1`, [b.id])).body_regions, ["BRAIN", "HEAD_NECK", "SPINE"]);
    await rejects(wf.createAppointment(rec, { patientId: (await newPatient()).id, examTypeIds: [], scannerId: sc.id, date: day, time: "18:00", priority: "ROUTINE" } as any), /at least one/);
    // rescheduling keeps all examinations
    await wf.rescheduleAppointment(rec, a.id, { date: day, time: "19:00", reason: "patient request" });
    assert.deepEqual((await one(`SELECT additional_exam_type_ids FROM appointments WHERE id=$1`, [a.id])).additional_exam_type_ids, [csp.id, lsp.id]);
  });

  test("contrast exams need the renal function test tracked; Ready needs a result", async () => {
    const rec = await actor("receptionist1");
    const sc = await testScanner("TEST renal"); const ex = await examType("BRAINC"); const day = nextOperatingDay();
    const p = await newPatient();
    const b = (extra: Record<string, unknown>, time: string) => ({ patientId: p.id, examTypeId: ex.id, scannerId: sc.id, date: day, time, priority: "ROUTINE", contrast: "on", ...extra });
    await rejects(wf.createAppointment(rec, b({}, "09:00") as any), /renal function test/);
    await rejects(wf.createAppointment(rec, b({ renalTestStatus: "READY" }, "09:00") as any), /result/i);
    const a = await wf.createAppointment(rec, b({ renalTestStatus: "READY", renalTestResult: "eGFR 92", renalTestDate: day }, "09:00") as any);
    assert.equal((await one(`SELECT renal_test_status FROM appointments WHERE id=$1`, [a.id])).renal_test_status, "READY");
  });

  test("declared implant locks scanning until MR safety marks it ready to proceed", async () => {
    const { a, rec } = await arrivedToday("TEST implant checklist");
    const rad = await actor("radiographer1"), mrso = await actor("mrso"), nurse = await actor("nurse1");
    await rejects(wf.saveImplantCheck(rec, a.id, { implantDeclared: "YES", implantType: "Knee" } as any), /./, ForbiddenError);
    await rejects(wf.saveImplantCheck(rad, a.id, { implantDeclared: "YES", implantType: "Knee", mrStatus: "MR_CONDITIONAL", compatible: "YES", verified: "on", ready: "on" } as any), /./, ForbiddenError);
    await wf.saveImplantCheck(rad, a.id, { implantDeclared: "YES", implantType: "Knee replacement", mrStatus: "MR_CONDITIONAL", compatible: "YES", verified: "on" } as any);
    await wf.saveScreening(rad, a.id, { answers: allNo(), pregnancyStatus: "NOT_APPLICABLE" } as any);
    await rejects(wf.decideScreening(rad, a.id, { decision: "CLEAR", notes: "" }), /implant|ready/i);
    // Ready requires verification + compatibility, and MR safety permission.
    await rejects(wf.saveImplantCheck(mrso, a.id, { implantDeclared: "YES", implantType: "Knee replacement", mrStatus: "MR_CONDITIONAL", compatible: "UNKNOWN", verified: "on", ready: "on" } as any), /compatible/i);
    await rejects(wf.saveImplantCheck(mrso, a.id, { implantDeclared: "YES", implantType: "Pacemaker", mrStatus: "MR_UNSAFE", compatible: "YES", verified: "on", ready: "on" } as any), /unsafe/i);
    await wf.saveImplantCheck(mrso, a.id, { implantDeclared: "YES", implantType: "Knee replacement", mrStatus: "MR_CONDITIONAL", compatible: "YES", verified: "on", ready: "on", notes: "Within 1.5T conditions" } as any);
    const row = await one(`SELECT implant_ready, implant_checked_by FROM appointments WHERE id=$1`, [a.id]);
    assert.equal(row.implant_ready, true); assert.equal(row.implant_checked_by, mrso.userId);
    await wf.decideScreening(mrso, a.id, { decision: "CLEAR", notes: "Implant checklist complete" });
    await wf.savePreparation(nurse, a.id, { complete: "1", metalRemoved: "on", gownChanged: "on", checklist: { procedure_explained: true, hearing_protection: true } } as any);
    // Withdrawing readiness after clearance re-locks scanning.
    await wf.saveImplantCheck(mrso, a.id, { implantDeclared: "YES", implantType: "Knee replacement", mrStatus: "MR_CONDITIONAL", compatible: "YES", verified: "on", notes: "Card details doubtful" } as any);
    await assert.rejects(wf.startScan(rad, a.id, {}));
    const trail = await q(`SELECT changed_by_name FROM appointment_audit WHERE appointment_id=$1 AND changed_fields ? 'implant_ready'`, [a.id]);
    assert.ok(trail.length >= 2, "implant readiness changes are in the appointment audit trail");
    const evs = await q(`SELECT event FROM workflow_events WHERE appointment_id=$1 AND event='IMPLANT_CHECK'`, [a.id]);
    assert.ok(evs.length >= 3);
  });
});

describe("Patient preparation instructions", () => {
  test("instructions per examination, contrast block, arrival time, SMS; edits go back to draft; approval needs permission", async () => {
    const { composeInstructions, prepNote, smsText } = await import("../src/lib/instructions");
    const ins = await import("../src/server/services/instructions");
    const blocks = await ins.getBlocks();
    const mre = await examType("MRE"), knee = await examType("KNEE");
    const exams = await ins.getExamInstructions([mre.id, knee.id]);
    const c = composeInstructions(exams, blocks, true);
    assert.equal(c.arriveEarly, 60);
    assert.deepEqual(c.specific.map((e) => e.code), ["MRE"], "knee has no special preparation");
    assert.ok(c.contrast && c.general); assert.equal(c.approved, false);
    assert.match(prepNote(exams, true), /4–6 hours.*eGFR/);
    assert.match(smsText({ hospital: "The Bank Hospital", patientName: "Ama Mensah", exams, blocks, contrast: true, when: "Monday", phone: "030 000 0000" }), /Dear Ama.*arrive 60 minutes early/);
    const sup = await actor("supervisor"), nurse = await actor("nurse1");
    await rejects(ins.approveExamInstructions(nurse, knee.id), /prep.protocols.approve/, ForbiddenError);
    await ins.approveExamInstructions(sup, knee.id);
    assert.equal((await one(`SELECT patient_instructions_status FROM exam_types WHERE id=$1`, [knee.id])).patient_instructions_status, "APPROVED");
    await ins.saveExamInstructions(sup, knee.id, { patientInstructions: "No special preparation is needed for this scan.\nWear loose clothing.", patientSms: "Wear loose clothing.", arriveEarlyMin: "30" });
    assert.equal((await one(`SELECT patient_instructions_status FROM exam_types WHERE id=$1`, [knee.id])).patient_instructions_status, "DRAFT", "edit returns to draft");
    await ins.approveBlock(sup, "GENERAL");
    assert.equal((await ins.getBlocks()).find((b) => b.key === "GENERAL")!.status, "APPROVED");
  });
});
