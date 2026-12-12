// MRI documents & forms library.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { q, one, txAs } from "@/lib/db";
import { parseForm } from "@/lib/forms";
import { type Actor, assertCan } from "../actor";
import { audit } from "../audit";
import { DomainError, NotFoundError } from "../errors";
import { getSettings } from "../settings";
import { putObject } from "../storage";
import { parse, reqStr, optStr } from "../validation";

export interface MriForm {
  id: string; title: string; category: string; description: string | null; body: string | null; file_stored_name: string | null;
  file_original_name: string | null; file_mime: string | null; file_size: number | null; version: string; is_active: boolean; sort_order: number;
  updated_at: string; updated_by_name: string | null;
}

const COLS = `f.id, f.title, f.category, f.description, f.body, f.file_stored_name, f.file_original_name, f.file_mime, f.file_size, f.version, f.is_active, f.sort_order, f.updated_at, u.full_name AS updated_by_name`;

export async function listForms(includeArchived = false): Promise<MriForm[]> {
  return q(`SELECT ${COLS} FROM mri_forms f LEFT JOIN users u ON u.id = f.updated_by ${includeArchived ? "" : "WHERE f.is_active"}
            ORDER BY f.is_active DESC, CASE f.category WHEN 'CONSENT' THEN 1 WHEN 'CONTRAST' THEN 2 WHEN 'PROCEDURE' THEN 3 ELSE 4 END, f.sort_order, f.title`);
}
export async function getForm(id: string): Promise<MriForm | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return one(`SELECT ${COLS} FROM mri_forms f LEFT JOIN users u ON u.id = f.updated_by WHERE f.id = $1`, [id]);
}

const formSchema = z.object({
  title: reqStr("Title", 150),
  category: z.enum(["CONSENT", "CONTRAST", "PROCEDURE", "OTHER"]),
  description: optStr,
  version: z.preprocess((v) => (v === "" || v == null ? "1.0" : v), z.string().trim().max(20)),
  body: optStr,
});

function checkBody(body: string | null) {
  if (!body) throw new DomainError("Write the form content.");
  if (body.length > 30000) throw new DomainError("The form is too long (30,000 characters maximum).");
  if (parseForm(body).length === 0) throw new DomainError("The form has no content.");
}

export async function saveForm(actor: Actor, id: string | null, input: Record<string, unknown>) {
  assertCan(actor, "forms.manage");
  const d = parse(formSchema, input);
  return txAs(actor, async (db) => {
    const existing = id ? await one(`SELECT * FROM mri_forms WHERE id=$1 FOR UPDATE`, [id], db) : null;
    if (id && !existing) throw new NotFoundError("Document");
    if (!existing?.file_stored_name) checkBody(d.body);
    if (existing) {
      await q(`UPDATE mri_forms SET title=$2, category=$3, description=$4, version=$5, body=COALESCE($6, body), updated_by=$7, updated_at=now() WHERE id=$1`,
        [id, d.title, d.category, d.description, d.version, existing.file_stored_name ? null : d.body, actor.userId], db);
      await audit(db, actor, "form.update", "mri_form", id, { title: d.title, version: d.version });
      return { id: id! };
    }
    const r = await one(`INSERT INTO mri_forms (title, category, description, version, body, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING id`,
      [d.title, d.category, d.description, d.version, d.body, actor.userId], db);
    await audit(db, actor, "form.create", "mri_form", r!.id, { title: d.title });
    return { id: r!.id as string };
  });
}

const FILE_TYPES: Record<string, { ext: string; mime: string; magic: (b: Buffer) => boolean }> = {
  pdf: { ext: "pdf", mime: "application/pdf", magic: (b) => b.subarray(0, 5).toString() === "%PDF-" },
  docx: { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
};

/** Add an existing PDF or Word (.docx) document to the library. */
export async function uploadForm(actor: Actor, input: Record<string, unknown>, file: File | null) {
  assertCan(actor, "forms.manage");
  const d = parse(formSchema, input);
  if (!file || file.size === 0) throw new DomainError("Choose a PDF or Word (.docx) file.");
  const { uploadMaxMb } = await getSettings();
  if (file.size > uploadMaxMb * 1024 * 1024) throw new DomainError(`File exceeds the ${uploadMaxMb} MB limit.`);
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  const t = FILE_TYPES[ext];
  const buf = Buffer.from(await file.arrayBuffer());
  if (!t || !t.magic(buf)) throw new DomainError("Only PDF or Word (.docx) files are accepted. Save older .doc files as .docx first.");
  const stored = `${randomUUID()}.${t.ext}`;
  await putObject(stored, buf, t.mime);
  const original = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 150);
  return txAs(actor, async (db) => {
    const r = await one(`INSERT INTO mri_forms (title, category, description, version, file_stored_name, file_original_name, file_mime, file_size, created_by, updated_by)
                         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING id`, [d.title, d.category, d.description, d.version, stored, original, t.mime, buf.length, actor.userId], db);
    await audit(db, actor, "form.upload", "mri_form", r!.id, { title: d.title, size: buf.length });
    return { id: r!.id as string };
  });
}

export async function setFormActive(actor: Actor, id: string, active: boolean) {
  assertCan(actor, "forms.manage");
  await txAs(actor, async (db) => {
    const r = await one(`UPDATE mri_forms SET is_active=$2, updated_by=$3, updated_at=now() WHERE id=$1 RETURNING id`, [id, active, actor.userId], db);
    if (!r) throw new NotFoundError("Document");
    await audit(db, actor, active ? "form.restore" : "form.archive", "mri_form", id, {});
  });
}
