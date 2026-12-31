import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, actor, testScanner, examType, newPatient, one } from "./helpers";
import { saveUser } from "../src/server/services/admin";
import * as wf from "../src/server/services/workflow";
import { addDays, localDate } from "../src/lib/time";
import { listStaff } from "../src/server/queries";

before(setup);
after(teardown);

test("new radiographer login gets a staff profile and appears in the radiographer list", async () => {
  const admin = await actor("admin");
  const role = await one(`SELECT id FROM roles WHERE code='RADIOGRAPHER'`);
  const recRole = await one(`SELECT id FROM roles WHERE code='RECEPTIONIST'`);
  const u = await saveUser(admin, null, { username: `rad${Date.now()}`, fullName: "Ama Test Radiographer", roleId: role.id, isActive: "on", password: "Str0ng!Passw0rd#" } as any);
  const row = await one(`SELECT staff_id FROM users WHERE id=$1`, [u.id]);
  assert.ok(row.staff_id);
  assert.ok((await listStaff("radiographers")).some((s: any) => s.id === row.staff_id));
  const r = await saveUser(admin, null, { username: `rec${Date.now()}`, fullName: "Test Receptionist", roleId: recRole.id, isActive: "on", password: "Str0ng!Passw0rd#" } as any);
  assert.equal((await one(`SELECT staff_id FROM users WHERE id=$1`, [r.id])).staff_id, null);
});

test("appointments cannot be booked in the past", async () => {
  const rec = await actor("receptionist1");
  const sc = await testScanner("TEST past"), ex = await examType("BRAIN"), p = await newPatient();
  await assert.rejects(wf.createAppointment(rec, { patientId: p.id, examTypeId: ex.id, scannerId: sc.id, date: addDays(localDate(), -1), time: "10:00",
    clinicalIndication: "Test", referringDoctor: "Dr T", referringDepartment: "Neuro", priority: "ROUTINE", patientType: "OUTPATIENT", contrast: false } as any), /already passed/);
});

test("Radiology Manager role can manage the department but not edit clinical records", async () => {
  const m = await actor("radmanager");
  for (const p of ["dashboard.executive", "reports.export", "incidents.manage", "roster.manage", "forms.manage", "admin.audit"]) assert.ok(m.permissions.has(p), p);
  for (const p of ["patients.manage", "appointments.manage", "screening.record", "safety.clear", "scanning.perform", "contrast.administer", "admin.users"]) assert.ok(!m.permissions.has(p), p);
});
