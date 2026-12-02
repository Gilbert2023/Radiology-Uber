// Patient preparation instructions – composition shared by the booking form, the printable sheet and SMS text.

export interface InstructionBlock { key: "GENERAL" | "CONTRAST" | "SEDATION"; title: string; body: string; sms: string | null; status: string }
export interface ExamInstruction { id: string; name: string; patient_instructions: string | null; patient_sms: string | null; arrive_early_min: number; patient_instructions_status: string }

const NO_PREP = /^no special preparation/i;

/** Lines of a stored text block (one instruction per line). */
export const lines = (t: string | null | undefined) => (t ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export function composeInstructions<E extends ExamInstruction>(exams: E[], blocks: InstructionBlock[], contrast: boolean) {
  const block = (k: InstructionBlock["key"]) => blocks.find((b) => b.key === k);
  const general = block("GENERAL"), con = contrast ? block("CONTRAST") : undefined;
  const specific = exams.filter((e) => e.patient_instructions && !NO_PREP.test(e.patient_instructions.trim()));
  const arriveEarly = Math.max(30, ...exams.map((e) => e.arrive_early_min ?? 30));
  const approved = [general, con].every((b) => !b || b.status === "APPROVED") && exams.every((e) => e.patient_instructions_status === "APPROVED");
  return { general, contrast: con, sedation: block("SEDATION"), specific, arriveEarly, approved };
}

/** Short note stored on the booking ("Preparation note"). */
export function prepNote(exams: ExamInstruction[], contrast: boolean) {
  const parts = exams.map((e) => e.patient_sms).filter(Boolean) as string[];
  if (contrast) parts.push("Contrast: recent kidney blood test (eGFR) needed.");
  const early = Math.max(30, ...exams.map((e) => e.arrive_early_min ?? 30));
  if (early > 30) parts.push(`Arrive ${early} min early.`);
  return [...new Set(parts)].join(" ") || "Standard MRI preparation (no special preparation for this examination).";
}

/** SMS / WhatsApp message to the patient. */
export function smsText(o: { hospital: string; patientName: string; exams: ExamInstruction[]; blocks: InstructionBlock[]; contrast: boolean; when: string; phone?: string | null }) {
  const c = composeInstructions(o.exams, o.blocks, o.contrast);
  const first = o.patientName.split(/\s+/)[0];
  const specific = o.exams.map((e) => e.patient_sms).filter(Boolean);
  return [
    `${o.hospital} MRI: Dear ${first}, your MRI (${o.exams.map((e) => e.name.replace(/^MRI\s+/i, "")).join(" + ")}) is on ${o.when}.`,
    `Please arrive ${c.arriveEarly} minutes early.`,
    ...specific,
    c.contrast?.sms ?? "",
    c.general?.sms ?? "",
    o.phone ? `Questions: ${o.phone}.` : "",
  ].filter(Boolean).join(" ");
}
