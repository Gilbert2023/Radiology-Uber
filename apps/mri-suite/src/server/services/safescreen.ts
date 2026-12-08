// MRI SafeScreen – central storage for camera-captured MRI safety screening forms.
// The phone app (public/safescreen) captures, reads and flags a paper form, then uploads it here.
// Rules enforced on the server (the phone is never trusted for these):
//  - only users with safescreen.capture can create or update a record or upload pages;
//  - only users with safety.clear (MR safety personnel / supervisor) can record a sign-off decision,
//    and the signer is always the signed-in user, whatever name the phone sends;
//  - approved / conditional / do-not-scan records are final and cannot be changed afterwards.
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { q, one, tx } from "@/lib/db";
import { type Actor, assertCan } from "../actor";
import { audit } from "../audit";
import { DomainError, ForbiddenError, NotFoundError } from "../errors";
import { putObject } from "../storage";

export const FINAL_STATUSES = ["approved", "conditional", "rejected"] as const;
export const DECISIONS = ["approved", "conditional", "hold", "rejected"] as const;
export const STATUS_LABEL: Record<string, string> = {
  pending: "Awaiting screening", screened: "Awaiting MRSO", approved: "Approved", conditional: "Approved with conditions",
  hold: "On hold", rejected: "Do not scan",
};
export const MAX_PAGE_BYTES = 4 * 1024 * 1024;

const str = (max: number) => z.string().trim().max(max);
const flagSchema = z.object({
  tier: z.enum(["stop", "review", "caution", "gap"]), concept: str(60).optional(), title: str(200), evidence: str(600).optional(),
  also: z.array(str(600)).max(10).optional(), answer: str(20).optional(), note: str(200).optional(), check: str(600).optional(),
  conf: z.number().nullable().optional(), lineNo: z.number().nullable().optional(),
}).passthrough();

export const recordSchema = z.object({
  id: z.string().regex(/^SS-[0-9]{6}-[A-Z0-9]{4,10}$/, "Invalid record id"),
  createdAt: z.string().datetime({ offset: true }),
  patient: z.object({
    id: str(60).min(1, "Accession / patient ID is required"),
    age: z.union([z.string(), z.number()]).optional().nullable(),
    sex: z.string().optional().nullable(),
    exam: str(120).optional().nullable(),
    contrast: z.boolean().optional(),
    scanner: str(60).optional().nullable(),
  }),
  status: z.enum(["pending", "screened", ...DECISIONS]),
  lines: z.array(z.object({ text: str(500), conf: z.number().optional(), page: z.number().optional() }).passthrough()).max(2000).default([]),
  result: z.object({
    overall: z.enum(["stop", "review", "caution", "clear"]),
    counts: z.record(z.string(), z.number()),
    flags: z.array(flagSchema).max(200),
  }).passthrough().nullable().optional(),
  verified: z.record(z.string(), z.any()).default({}),
  signoff: z.object({
    decision: z.enum(DECISIONS), notes: str(2000).optional().default(""),
    conditions: z.object({ sar: str(60).optional(), b1: str(20).optional(), sfg: str(20).optional(), time: str(20).optional() }).nullable().optional(),
    verbalCheck: z.boolean().optional().default(false),
    signature: z.string().max(400_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, "Invalid signature image").optional(),
  }).passthrough().nullable().optional(),
  audit: z.array(z.object({ at: z.string(), by: str(120), action: str(300) })).max(500).default([]),
  pageCount: z.number().int().min(0).max(20).default(0),
});
export type RecordInput = z.infer<typeof recordSchema>;

/** Key that encrypts a user's not-yet-uploaded forms on the phone. Created on first use. */
export async function deviceKey(actor: Actor): Promise<string> {
  const row = await one(`INSERT INTO safescreen_device_keys (user_id, key) VALUES ($1,$2)
      ON CONFLICT (user_id) DO UPDATE SET user_id=EXCLUDED.user_id RETURNING key`, [actor.userId, randomBytes(32).toString("base64")]);
  return row!.key;
}

export function profile(actor: Actor) {
  return {
    userId: actor.userId, username: actor.username, name: actor.fullName, role: actor.roleName, roleCode: actor.roleCode,
    canCapture: actor.permissions.has("safescreen.capture"), canSign: actor.permissions.has("safety.clear"),
    canView: actor.permissions.has("screening.view"),
  };
}

/** Create or update a record from the phone. Returns the stored record. */
export async function saveRecord(actor: Actor, raw: unknown) {
  assertCan(actor, "safescreen.capture");
  const parsed = recordSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError("Invalid SafeScreen record: " + parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ").slice(0, 300));
  const r = parsed.data;
  const isDecision = (DECISIONS as readonly string[]).includes(r.status);
  if (isDecision) {
    if (!actor.permissions.has("safety.clear")) throw new ForbiddenError("Only authorised MR safety personnel can record a sign-off decision.");
    if (!r.signoff || r.signoff.decision !== r.status) throw new DomainError("A sign-off with the decision is required.");
    if (!r.signoff.signature) throw new DomainError("The sign-off must be signed.");
    if (r.status === "approved" && !r.signoff.verbalCheck) throw new DomainError("Confirm the verbal re-check before approving.");
  }
  if (r.status !== "pending" && !r.result) throw new DomainError("Screening result is missing.");
  const age = r.patient.age === "" || r.patient.age == null ? null : Number(r.patient.age);
  if (age !== null && (!Number.isInteger(age) || age < 0 || age > 130)) throw new DomainError("Age must be a whole number of years.");
  const sex = r.patient.sex === "F" || r.patient.sex === "M" ? r.patient.sex : null;

  return tx(async (db) => {
    const existing = await one(`SELECT * FROM safescreen_records WHERE id=$1 FOR UPDATE`, [r.id], db);
    if (existing && (FINAL_STATUSES as readonly string[]).includes(existing.status))
      throw new DomainError(`This form was already signed off (${STATUS_LABEL[existing.status]}) and can no longer be changed.`, "CONFLICT");
    if (existing?.decision && !actor.permissions.has("safety.clear"))
      throw new ForbiddenError("This form is on hold by MR safety personnel; only they can change it.");
    const appt = await one(`SELECT id FROM appointments WHERE lower(accession_no)=lower($1)`, [r.patient.id], db);
    const signoff = isDecision ? { ...r.signoff, mrso: actor.fullName, mrsoUsername: actor.username, at: new Date().toISOString() } : null;
    const result = r.result ?? null;
    const values = [
      r.id, actor.hospitalId, r.patient.id, appt?.id ?? null, age, sex, r.patient.exam || null, !!r.patient.contrast, r.patient.scanner || null,
      r.status, result?.overall ?? null, result ? JSON.stringify(result.counts) : null, JSON.stringify(result?.flags ?? []),
      JSON.stringify(r.lines), JSON.stringify(r.verified), r.pageCount, actor.userId, r.createdAt,
      isDecision ? r.status : null, signoff ? JSON.stringify(signoff) : null, JSON.stringify(r.audit),
    ];
    let row;
    if (!existing) {
      row = await one(`INSERT INTO safescreen_records (id, hospital_id, accession_no, appointment_id, patient_age, patient_sex, exam, contrast, scanner,
          status, overall, counts, flags, lines, verified, page_count, captured_by, captured_at, decision, signoff, device_audit,
          screened_by, screened_at, signed_by, signed_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
          CASE WHEN $10 <> 'pending' THEN $17::uuid END, CASE WHEN $10 <> 'pending' THEN now() END,
          CASE WHEN $19::text IS NOT NULL THEN $17::uuid END, CASE WHEN $19::text IS NOT NULL THEN now() END)
        RETURNING *`, values, db);
    } else {
      row = await one(`UPDATE safescreen_records SET accession_no=$3, appointment_id=$4, patient_age=$5, patient_sex=$6, exam=$7, contrast=$8, scanner=$9,
          status=$10, overall=$11, counts=$12, flags=$13, lines=$14, verified=$15, page_count=GREATEST(page_count,$16), decision=$19, signoff=$20, device_audit=$21,
          screened_by = CASE WHEN screened_by IS NULL AND $10 <> 'pending' THEN $17::uuid ELSE screened_by END,
          screened_at = CASE WHEN screened_at IS NULL AND $10 <> 'pending' THEN now() ELSE screened_at END,
          signed_by = CASE WHEN $19::text IS NOT NULL THEN $17::uuid ELSE NULL END,
          signed_at = CASE WHEN $19::text IS NOT NULL THEN now() ELSE NULL END,
          updated_at = now()
        WHERE id=$1 AND hospital_id=$2 AND $18::timestamptz IS NOT NULL RETURNING *`, values, db);
      if (!row) throw new NotFoundError("SafeScreen record");
    }
    const action = isDecision ? "safescreen.signoff" : existing ? "safescreen.update" : "safescreen.create";
    await audit(db, actor, action, "safescreen", r.id, { status: r.status, accession: r.patient.id, overall: result?.overall ?? null });
    return row!;
  });
}

const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Store one page photo for a record (replaces an earlier upload of the same page). */
export async function savePage(actor: Actor, recordId: string, pageNo: number, buf: Buffer, meta: { quality?: unknown; label?: string } = {}) {
  assertCan(actor, "safescreen.capture");
  if (!Number.isInteger(pageNo) || pageNo < 1 || pageNo > 20) throw new DomainError("Invalid page number.");
  if (!buf.length || buf.length > MAX_PAGE_BYTES) throw new DomainError("Page image must be between 1 byte and 4 MB.");
  if (!isJpeg(buf)) throw new DomainError("Page images must be JPEG.");
  const rec = await one(`SELECT status FROM safescreen_records WHERE id=$1 AND hospital_id=$2`, [recordId, actor.hospitalId]);
  if (!rec) throw new NotFoundError("SafeScreen record");
  const sha = createHash("sha256").update(buf).digest("hex");
  const same = await one(`SELECT id FROM safescreen_pages WHERE record_id=$1 AND page_no=$2 AND sha256=$3`, [recordId, pageNo, sha]);
  if (same) return same; // already uploaded (retry after a dropped connection)
  if ((FINAL_STATUSES as readonly string[]).includes(rec.status)) throw new DomainError("This form was already signed off and can no longer be changed.", "CONFLICT");
  const stored = `${randomUUID()}.jpg`;
  await putObject(stored, buf, "image/jpeg");
  const row = await one(`INSERT INTO safescreen_pages (record_id, page_no, stored_name, size_bytes, sha256, quality, label, uploaded_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (record_id, page_no) DO UPDATE SET stored_name=EXCLUDED.stored_name, size_bytes=EXCLUDED.size_bytes, sha256=EXCLUDED.sha256,
        quality=EXCLUDED.quality, label=EXCLUDED.label, uploaded_by=EXCLUDED.uploaded_by, uploaded_at=now()
      RETURNING id`, [recordId, pageNo, stored, buf.length, sha, meta.quality ? JSON.stringify(meta.quality) : null, meta.label?.slice(0, 120) ?? null, actor.userId]);
  await q(`UPDATE safescreen_records SET page_count=GREATEST(page_count,$2), updated_at=now() WHERE id=$1`, [recordId, pageNo]);
  await audit(undefined, actor, "safescreen.page_upload", "safescreen", recordId, { page: pageNo, size: buf.length });
  return row!;
}

export interface ListFilter { q?: string; status?: string; userId?: string; role?: string; from?: string; to?: string; limit?: number }

const LIST_SELECT = `SELECT r.id, r.accession_no, r.appointment_id, r.exam, r.patient_age, r.patient_sex, r.contrast, r.status, r.overall, r.counts,
    r.page_count, r.captured_at, r.signed_at, r.updated_at, r.decision,
    cu.full_name AS captured_by_name, cr.name AS captured_by_role, cr.code AS captured_by_role_code,
    su.full_name AS signed_by_name,
    (SELECT p.id FROM safescreen_pages p WHERE p.record_id=r.id ORDER BY p.page_no LIMIT 1) AS first_page_id
  FROM safescreen_records r
  JOIN users cu ON cu.id=r.captured_by JOIN roles cr ON cr.id=cu.role_id
  LEFT JOIN users su ON su.id=r.signed_by`;

export async function listRecords(actor: Actor, f: ListFilter = {}) {
  assertCan(actor, "screening.view");
  const where = ["r.hospital_id=$1"], params: unknown[] = [actor.hospitalId];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  if (f.status) where.push(`r.status=${p(f.status)}`);
  if (f.userId) { const x = p(f.userId); where.push(`(r.captured_by=${x} OR r.signed_by=${x})`); }
  if (f.role) where.push(`cr.code=${p(f.role)}`);
  if (f.from) where.push(`r.captured_at >= (${p(f.from)}::date AT TIME ZONE 'Africa/Accra')`);
  if (f.to) where.push(`r.captured_at < ((${p(f.to)}::date + 1) AT TIME ZONE 'Africa/Accra')`);
  if (f.q) { const x = p(`%${f.q}%`); where.push(`(r.accession_no ILIKE ${x} OR r.exam ILIKE ${x} OR cu.full_name ILIKE ${x} OR su.full_name ILIKE ${x} OR r.id ILIKE ${x})`); }
  const limit = Math.max(1, Math.min(Number(f.limit) || 300, 1000));
  return q(`${LIST_SELECT} WHERE ${where.join(" AND ")} ORDER BY r.captured_at DESC LIMIT ${limit}`, params);
}

export async function getRecord(actor: Actor, id: string) {
  assertCan(actor, "screening.view");
  const r = await one(`SELECT r.*, cu.full_name AS captured_by_name, cr.name AS captured_by_role, su.full_name AS signed_by_name,
      sb.full_name AS screened_by_name, a.accession_no AS appt_accession
    FROM safescreen_records r JOIN users cu ON cu.id=r.captured_by JOIN roles cr ON cr.id=cu.role_id
    LEFT JOIN users su ON su.id=r.signed_by LEFT JOIN users sb ON sb.id=r.screened_by LEFT JOIN appointments a ON a.id=r.appointment_id
    WHERE r.id=$1 AND r.hospital_id=$2`, [id, actor.hospitalId]);
  if (!r) throw new NotFoundError("SafeScreen record");
  const pages = await q(`SELECT id, page_no, quality, label, size_bytes, uploaded_at FROM safescreen_pages WHERE record_id=$1 ORDER BY page_no`, [id]);
  const trail = await q(`SELECT at, username, action, details FROM audit_logs WHERE entity='safescreen' AND entity_id=$1 ORDER BY at`, [id]);
  return { ...r, pages, trail };
}

/** Shape a stored record the way the phone app holds it, so a form can be continued on another device. */
export function toClient(r: Awaited<ReturnType<typeof getRecord>>) {
  return {
    id: r.id, createdAt: new Date(r.captured_at).toISOString(), capturedBy: `${r.captured_by_name} (${r.captured_by_role})`,
    patient: { id: r.accession_no, age: r.patient_age ?? "", sex: r.patient_sex ?? "", exam: r.exam ?? "", contrast: r.contrast, scanner: r.scanner ?? "" },
    pages: r.pages.map((p: any) => ({ img: `/api/safescreen/pages/${p.id}`, q: p.quality ?? { grade: "good", issues: [] }, label: p.label ?? "Page", uploaded: true, serverId: p.id })),
    lines: r.lines, result: r.overall ? { overall: r.overall, counts: r.counts, flags: r.flags, linesRead: r.lines.length, lowLines: 0 } : null,
    verified: r.verified, signoff: r.signoff, status: r.status, audit: r.device_audit, synced: true, appointmentId: r.appointment_id,
  };
}

export async function getPageFile(actor: Actor, pageId: string) {
  assertCan(actor, "screening.view");
  if (!/^[0-9a-f-]{36}$/.test(pageId)) throw new NotFoundError("Page");
  const p = await one(`SELECT p.stored_name, p.record_id FROM safescreen_pages p JOIN safescreen_records r ON r.id=p.record_id
     WHERE p.id=$1 AND r.hospital_id=$2`, [pageId, actor.hospitalId]);
  if (!p) throw new NotFoundError("Page");
  return p as { stored_name: string; record_id: string };
}
