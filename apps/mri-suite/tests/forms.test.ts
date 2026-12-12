import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, actor, testScanner, examType, newPatient, nowSlot, one } from "./helpers";
import { parseForm } from "../src/lib/forms";
import { listForms, saveForm, setFormActive, uploadForm, getForm } from "../src/server/services/forms";
import { formPdf, formDocx } from "../src/server/formExport";
import * as wf from "../src/server/services/workflow";
import { DomainError, ForbiddenError } from "../src/server/errors";

before(setup);
after(teardown);

describe("MRI documents", () => {
  test("form language parses every block type", () => {
    const b = parseForm("# Heading\n_ Name | Age\n? Pacemaker?\n  ? Which one?\n[] A | B\n- item\n> note\n= Sign | Date\n|| Drug | Dose *3\n---\nPlain text");
    assert.deepEqual(b.map((x) => x.t), ["heading", "fields", "question", "question", "checks", "bullet", "note", "sign", "table", "space", "para"]);
    assert.equal((b[3] as any).indent, true);
    assert.deepEqual(b[8], { t: "table", columns: ["Drug", "Dose"], rows: 3 });
  });

  test("seeded forms render to PDF and Word", async () => {
    const forms = await listForms();
    assert.ok(forms.length >= 5);
    const meta = { title: forms[0].title, version: forms[0].version, hospital: "The Bank Hospital", department: "Radiology – MRI Unit" };
    for (const f of forms) {
      const pdf = await formPdf(f.body!, { ...meta, title: f.title });
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      const docx = await formDocx(f.body!, { ...meta, title: f.title });
      assert.equal(docx.subarray(0, 2).toString(), "PK");
    }
  });

  test("only managers can add, edit, upload and archive", async () => {
    const nurse = await actor("nurse1"), sup = await actor("supervisor");
    await assert.rejects(saveForm(nurse, null, { title: "X", category: "OTHER", body: "# X" }), ForbiddenError);
    await assert.rejects(saveForm(sup, null, { title: "Empty", category: "OTHER", body: "" }), DomainError);
    const { id } = await saveForm(sup, null, { title: "Test checklist", category: "PROCEDURE", body: "# Test\n? Fasted?" });
    await saveForm(sup, id, { title: "Test checklist", category: "PROCEDURE", version: "1.1", body: "# Test\n? Fasted 4 hours?" });
    assert.equal((await getForm(id))!.version, "1.1");
    await setFormActive(sup, id, false);
    assert.ok(!(await listForms()).some((f) => f.id === id));
    const fake = new File([Buffer.from("not a pdf")], "x.pdf");
    await assert.rejects(uploadForm(sup, { title: "Bad", category: "OTHER" }, fake), /Only PDF or Word/);
    const pdf = new File([Buffer.from("%PDF-1.4\n%test\n")], "consent.pdf");
    const up = await uploadForm(sup, { title: "Scanned consent", category: "CONSENT" }, pdf);
    assert.equal((await getForm(up.id))!.file_mime, "application/pdf");
  });
});

describe("Simplified patient journey (Yes/No confirmations)", () => {
  test("clearance → ready → scan → images sent to PACS completes the exam", async () => {
    const rec = await actor("receptionist1"), rad = await actor("radiographer1"), nurse = await actor("nurse1");
    const sc = await testScanner("TEST simple"), ex = await examType("BRAIN"), p = await newPatient();
    const s = nowSlot(-5);
    const a = await wf.createAppointment(rec, { patientId: p.id, examTypeId: ex.id, scannerId: sc.id, date: s.date, time: s.time, clinicalIndication: "Headache",
      referringDoctor: "Dr Test", referringDepartment: "Neurology", priority: "EMERGENCY", patientType: "OUTPATIENT", contrast: false } as any);
    await wf.recordArrival(rec, a.id, { identityVerified: "on", identityMethod: "Name + DOB" });
    await assert.rejects(wf.confirmScreening(rad, a.id, { decision: "CLEAR", questionnaireChecked: "", notes: "" }), /questionnaire/i);
    await assert.rejects(wf.confirmScreening(rad, a.id, { decision: "NOT_CLEARED", questionnaireChecked: "on", notes: "" }), DomainError);
    await wf.confirmScreening(rad, a.id, { decision: "CLEAR", questionnaireChecked: "on", notes: "" });
    assert.equal((await one(`SELECT screening_status FROM appointments WHERE id=$1`, [a.id])).screening_status, "CLEAR");
    await assert.rejects(wf.confirmPreparation(nurse, a.id, { ready: "NO", notes: "" }), DomainError);
    await wf.confirmPreparation(nurse, a.id, { ready: "YES", notes: "" });
    assert.equal((await one(`SELECT status FROM appointments WHERE id=$1`, [a.id])).status, "CLEARED");
    await wf.startScan(rad, a.id, {});
    await assert.rejects(wf.completeExamination(rad, a.id, null), DomainError);
    await wf.endScan(rad, a.id, { completionStatus: "COMPLETE" } as any);
    await wf.completeExamination(rad, a.id, null);
    const row = await one(`SELECT a.status, u.status AS pacs, u.verification_status FROM appointments a JOIN pacs_uploads u ON u.appointment_id=a.id WHERE a.id=$1`, [a.id]);
    assert.deepEqual([row.status, row.pacs, row.verification_status], ["COMPLETED", "SUCCESSFULLY_UPLOADED", "VERIFIED"]);
  });
});
