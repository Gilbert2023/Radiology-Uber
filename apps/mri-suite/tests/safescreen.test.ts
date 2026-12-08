import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "safescreen-test-"));
delete process.env.SUPABASE_URL;
import { setup, teardown, actor, one } from "./helpers";
import { saveRecord, savePage, listRecords, getRecord, deviceKey, toClient } from "../src/server/services/safescreen";
import { DomainError, ForbiddenError } from "../src/server/errors";

before(setup);
after(teardown);

let n = 0;
const newId = () => `SS-261208-T${String(++n).padStart(3, "0")}X`;
const SIG = "data:image/png;base64,iVBORw0KGgo=";
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const result = { overall: "stop", counts: { stop: 1, review: 0, caution: 0, gap: 0 },
  flags: [{ tier: "stop", title: "Metal in the eyes / orbit", evidence: "Welder? Yes [X] No [ ]", answer: "yes", check: "Orbit XR" }] };
function rec(over: Record<string, unknown> = {}) {
  return { id: newId(), createdAt: new Date().toISOString(), patient: { id: "BH-MR-TEST-1", exam: "MRI Brain", age: "45", sex: "F", contrast: false, scanner: "SIGNA 1.5T" },
    status: "screened", lines: [{ text: "Welder? Yes [X] No [ ]", conf: 91 }], result, verified: {}, audit: [{ at: new Date().toISOString(), by: "x", action: "Page 1 captured" }], pageCount: 1, ...over };
}
const signoff = (decision: string, extra = {}) => ({ decision, notes: "Orbit XR clear", verbalCheck: true, signature: SIG, mrso: "Someone Else", ...extra });

describe("SafeScreen central records", () => {
  test("radiographers and nurses can capture; receptionists and managers cannot", async () => {
    const rad = await actor("radiographer1"), nurse = await actor("nurse1"), rec1 = rec(), rec2 = rec();
    const row = await saveRecord(rad, rec1);
    assert.equal(row.status, "screened");
    assert.equal(row.captured_by, rad.userId);
    assert.equal(row.screened_by, rad.userId);
    await saveRecord(nurse, rec2);
    await assert.rejects(saveRecord(await actor("receptionist1"), rec()), ForbiddenError);
    await assert.rejects(saveRecord(await actor("manager"), rec()), ForbiddenError);
  });

  test("only MR safety personnel can sign off, and the signer is the signed-in user", async () => {
    const rad = await actor("radiographer1"), mrso = await actor("mrso");
    const r = rec(); await saveRecord(rad, r);
    await assert.rejects(saveRecord(rad, { ...r, status: "approved", signoff: signoff("approved") }), ForbiddenError);
    await assert.rejects(saveRecord(mrso, { ...r, status: "approved", signoff: signoff("approved", { verbalCheck: false }) }), /verbal re-check/);
    await assert.rejects(saveRecord(mrso, { ...r, status: "approved", signoff: signoff("approved", { signature: undefined }) }), /signed/);
    const row = await saveRecord(mrso, { ...r, status: "conditional", signoff: signoff("conditional", { conditions: { sar: "Normal operating mode", b1: "2.0" } }) });
    assert.equal(row.signed_by, mrso.userId);
    assert.equal(row.signoff.mrso, mrso.fullName); // name sent by the phone is ignored
    assert.equal(row.decision, "conditional");
  });

  test("signed-off forms are final; a hold can only be changed by MR safety personnel", async () => {
    const rad = await actor("radiographer1"), mrso = await actor("mrso");
    const r = rec(); await saveRecord(rad, r);
    await saveRecord(mrso, { ...r, status: "rejected", signoff: signoff("rejected") });
    await assert.rejects(saveRecord(mrso, { ...r, status: "approved", signoff: signoff("approved") }), /already signed off/);
    await assert.rejects(savePage(rad, r.id, 2, JPEG), /already signed off/);
    const h = rec(); await saveRecord(rad, h);
    await saveRecord(mrso, { ...h, status: "hold", signoff: signoff("hold") });
    await assert.rejects(saveRecord(rad, { ...h, status: "screened" }), /on hold/);
    const done = await saveRecord(mrso, { ...h, status: "approved", signoff: signoff("approved") });
    assert.equal(done.status, "approved");
  });

  test("links to the appointment by accession number", async () => {
    const appt = await one(`SELECT accession_no, id FROM appointments LIMIT 1`);
    const r = rec({ patient: { id: appt!.accession_no.toLowerCase(), exam: "MRI Knee" } });
    const row = await saveRecord(await actor("radiographer1"), r);
    assert.equal(row.appointment_id, appt!.id);
  });

  test("validates input", async () => {
    const rad = await actor("radiographer1");
    await assert.rejects(saveRecord(rad, rec({ id: "../../etc" })), DomainError);
    await assert.rejects(saveRecord(rad, rec({ patient: { id: "" } })), /required/);
    await assert.rejects(saveRecord(rad, rec({ result: null })), /result is missing/);
    await assert.rejects(saveRecord(rad, rec({ patient: { id: "X1", age: "200" } })), /Age/);
    const pending = await saveRecord(rad, rec({ status: "pending", result: null }));
    assert.equal(pending.screened_by, null);
  });

  test("stores page photos (JPEG only, retries are idempotent) and serves the record to other devices", async () => {
    const rad = await actor("radiographer1"), nurse = await actor("nurse1");
    const r = rec(); await saveRecord(rad, r);
    await assert.rejects(savePage(rad, r.id, 1, Buffer.from("%PDF-1.4 nope")), /JPEG/);
    await assert.rejects(savePage(rad, "SS-261208-NOPE", 1, JPEG), /not found/);
    const p1 = await savePage(rad, r.id, 1, JPEG, { quality: { grade: "good", issues: [] }, label: "Camera" });
    const again = await savePage(rad, r.id, 1, JPEG);
    assert.equal(again.id, p1.id);
    const full = await getRecord(nurse, r.id);
    assert.equal(full.pages.length, 1);
    assert.ok(full.trail.some((t: any) => t.action === "safescreen.create"));
    const c = toClient(full);
    assert.equal(c.pages[0].img, `/api/safescreen/pages/${p1.id}`);
    assert.equal(c.patient.id, "BH-MR-TEST-1");
  });

  test("everyone with screening access sees all staff's forms, with filters", async () => {
    const nurse = await actor("nurse1"), rad = await actor("radiographer1");
    const all = await listRecords(await actor("supervisor"));
    assert.ok(all.some((r) => r.captured_by_role_code === "NURSE") && all.some((r) => r.captured_by_role_code === "RADIOGRAPHER"));
    const nurses = await listRecords(rad, { role: "NURSE" });
    assert.ok(nurses.length > 0 && nurses.every((r) => r.captured_by_role_code === "NURSE"));
    const mine = await listRecords(rad, { userId: nurse.userId });
    assert.ok(mine.every((r) => r.captured_by_name === nurse.fullName));
    const rejected = await listRecords(rad, { status: "rejected" });
    assert.ok(rejected.every((r) => r.status === "rejected"));
    assert.equal((await listRecords(rad, { q: "no-such-accession" })).length, 0);
    await assert.rejects(listRecords(await actor("receptionist1")), ForbiddenError);
  });

  test("each user gets one stable device key", async () => {
    const rad = await actor("radiographer1");
    const k1 = await deviceKey(rad), k2 = await deviceKey(rad);
    assert.equal(k1, k2);
    assert.equal(Buffer.from(k1, "base64").length, 32);
    assert.notEqual(await deviceKey(await actor("nurse1")), k1);
  });
});
