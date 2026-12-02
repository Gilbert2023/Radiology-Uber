import { z } from "zod";
import { q, one, txAs } from "@/lib/db";
import type { InstructionBlock, ExamInstruction } from "@/lib/instructions";
import { type Actor, assertCan } from "../actor";
import { audit } from "../audit";
import { DomainError, NotFoundError } from "../errors";
import { parse, reqStr, optStr } from "../validation";

export const EXAM_INSTRUCTION_COLS = `id, code, name, patient_instructions, patient_sms, arrive_early_min, patient_instructions_status, patient_instructions_approved_at`;

export async function getBlocks(): Promise<InstructionBlock[]> {
  return q(`SELECT key, title, body, sms, status, approved_at, updated_at FROM patient_instruction_blocks ORDER BY CASE key WHEN 'GENERAL' THEN 1 WHEN 'CONTRAST' THEN 2 ELSE 3 END`);
}
export async function getExamInstructions(ids?: string[]): Promise<(ExamInstruction & { code: string })[]> {
  if (ids) {
    if (!ids.length) return [];
    const rows = await q(`SELECT ${EXAM_INSTRUCTION_COLS} FROM exam_types WHERE id = ANY($1::uuid[])`, [ids]);
    return ids.map((id) => rows.find((r: any) => r.id === id)).filter(Boolean);
  }
  return q(`SELECT ${EXAM_INSTRUCTION_COLS} FROM exam_types WHERE is_active ORDER BY name`);
}

const blockSchema = z.object({ title: reqStr("Title", 120), body: reqStr("Instructions", 4000), sms: optStr });
/** Any edit returns the text to DRAFT until it is approved again. */
export async function saveBlock(actor: Actor, key: string, input: Record<string, unknown>) {
  assertCan(actor, "prep.protocols.manage");
  const d = parse(blockSchema, input);
  if (d.sms && d.sms.length > 200) throw new DomainError("Keep the SMS line under 200 characters.");
  await txAs(actor, async (db) => {
    const r = await one(`UPDATE patient_instruction_blocks SET title=$2, body=$3, sms=$4, status='DRAFT', approved_by=NULL, approved_at=NULL, updated_by=$5, updated_at=now() WHERE key=$1 RETURNING key`,
      [key, d.title, d.body, d.sms, actor.userId], db);
    if (!r) throw new NotFoundError("Instruction block");
    await audit(db, actor, "patient_instructions.update", "instruction_block", null, { key });
  });
}
export async function approveBlock(actor: Actor, key: string) {
  assertCan(actor, "prep.protocols.approve");
  await txAs(actor, async (db) => {
    const r = await one(`UPDATE patient_instruction_blocks SET status='APPROVED', approved_by=$2, approved_at=now() WHERE key=$1 RETURNING key`, [key, actor.userId], db);
    if (!r) throw new NotFoundError("Instruction block");
    await audit(db, actor, "patient_instructions.approve", "instruction_block", null, { key });
  });
}

const examSchema = z.object({ patientInstructions: reqStr("Instructions", 4000), patientSms: optStr, arriveEarlyMin: z.coerce.number().int().min(0).max(180) });
export async function saveExamInstructions(actor: Actor, examId: string, input: Record<string, unknown>) {
  assertCan(actor, "prep.protocols.manage");
  const d = parse(examSchema, input);
  if (d.patientSms && d.patientSms.length > 200) throw new DomainError("Keep the SMS line under 200 characters.");
  await txAs(actor, async (db) => {
    const r = await one(`UPDATE exam_types SET patient_instructions=$2, patient_sms=$3, arrive_early_min=$4, patient_instructions_status='DRAFT',
        patient_instructions_approved_by=NULL, patient_instructions_approved_at=NULL, patient_instructions_updated_by=$5, patient_instructions_updated_at=now() WHERE id=$1 RETURNING id`,
      [examId, d.patientInstructions, d.patientSms, d.arriveEarlyMin, actor.userId], db);
    if (!r) throw new NotFoundError("Examination");
    await audit(db, actor, "patient_instructions.update", "exam_type", examId, {});
  });
}
export async function approveExamInstructions(actor: Actor, examId: string) {
  assertCan(actor, "prep.protocols.approve");
  await txAs(actor, async (db) => {
    const r = await one(`UPDATE exam_types SET patient_instructions_status='APPROVED', patient_instructions_approved_by=$2, patient_instructions_approved_at=now() WHERE id=$1 AND patient_instructions IS NOT NULL RETURNING id`, [examId, actor.userId], db);
    if (!r) throw new NotFoundError("Examination");
    await audit(db, actor, "patient_instructions.approve", "exam_type", examId, {});
  });
}
