import { CheckCircle2 } from "lucide-react";
import { Card, Badge, Notice } from "@/components/ui";
import { ActionForm, SubmitButton, Modal } from "@/components/client/forms";
import { getBlocks, getExamInstructions } from "@/server/services/instructions";
import { lines } from "@/lib/instructions";
import { fmtDate } from "@/lib/time";
import { saveBlockAction, approveBlockAction, saveExamInstructionsAction, approveExamInstructionsAction } from "./actions";

const StatusBadge = ({ status, at }: { status: string; at?: string | null }) => status === "APPROVED"
  ? <Badge className="bg-green-100 text-green-800 ring-green-300"><CheckCircle2 className="h-3 w-3" />Approved{at ? ` ${fmtDate(at)}` : ""}</Badge>
  : <Badge className="bg-amber-50 text-amber-800 ring-amber-300">Draft – needs approval</Badge>;

export async function PatientInstructionsTab({ canEdit, canApprove }: { canEdit: boolean; canApprove: boolean }) {
  const [blocks, exams] = await Promise.all([getBlocks(), getExamInstructions()]);
  const drafts = blocks.filter((b) => b.status !== "APPROVED").length + exams.filter((e) => e.patient_instructions_status !== "APPROVED").length;
  return (
    <div className="space-y-4">
      <Notice tone={drafts ? "warning" : "success"} title={drafts ? `${drafts} instruction text(s) awaiting approval` : "All patient instructions approved"}>
        This is what patients are told before their scan: it appears while booking, on the printable instruction sheet and in the SMS / WhatsApp message.
        The starting text follows common MRI practice and must be checked by the MRI unit (radiologist / supervisor). Any edit returns the text to draft until it is approved again.
      </Notice>
      <div className="grid gap-4 xl:grid-cols-3">
        {blocks.map((b) => (
          <Card key={b.key} title={b.title} subtitle={b.key === "GENERAL" ? "Given to every patient" : b.key === "CONTRAST" ? "Added when contrast is required" : "For sedation / anaesthesia cases"}
            actions={<StatusBadge status={b.status} at={(b as any).approved_at} />}>
            <ul className="ml-5 list-disc space-y-1 text-sm">{lines(b.body).map((l, i) => <li key={i}>{l}</li>)}</ul>
            {b.sms && <p className="mt-2 text-xs text-slate-500"><b>SMS:</b> {b.sms}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {canEdit && <Modal title={`Edit – ${b.title}`} wide trigger="Edit" triggerClass="btn-secondary btn-sm">
                <ActionForm action={saveBlockAction} className="space-y-3"><input type="hidden" name="key" value={b.key} />
                  <div><label className="label">Title *</label><input name="title" className="input" required defaultValue={b.title} /></div>
                  <div><label className="label">Instructions * <span className="font-normal normal-case text-slate-500">– one instruction per line</span></label><textarea name="body" rows={10} className="input" required defaultValue={b.body} /></div>
                  <div><label className="label">SMS line</label><input name="sms" className="input" maxLength={200} defaultValue={b.sms ?? ""} /></div>
                  <SubmitButton>Save as draft</SubmitButton></ActionForm></Modal>}
              {canApprove && b.status !== "APPROVED" && <ActionForm action={approveBlockAction}><input type="hidden" name="key" value={b.key} /><SubmitButton className="btn-primary btn-sm">Approve</SubmitButton></ActionForm>}
            </div>
          </Card>
        ))}
      </div>
      <Card title="Examination-specific instructions" bodyClass="p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Examination</th><th>What the patient is told</th><th>SMS line</th><th>Arrive early</th><th>Status</th><th /></tr></thead>
          <tbody>{exams.map((e) => (
            <tr key={e.id} className="align-top">
              <td className="font-medium">{e.name}<div className="font-mono text-xs text-slate-500">{e.code}</div></td>
              <td className="min-w-[280px] text-sm"><ul className="ml-4 list-disc">{lines(e.patient_instructions).map((l, i) => <li key={i}>{l}</li>)}</ul></td>
              <td className="text-xs text-slate-600">{e.patient_sms ?? "—"}</td>
              <td className="tabular-nums">{e.arrive_early_min} min</td>
              <td><StatusBadge status={e.patient_instructions_status} at={(e as any).patient_instructions_approved_at} /></td>
              <td className="whitespace-nowrap">
                {canEdit && <Modal title={`Patient instructions – ${e.name}`} wide trigger="Edit" triggerClass="btn-secondary btn-sm">
                  <ActionForm action={saveExamInstructionsAction} className="space-y-3"><input type="hidden" name="id" value={e.id} />
                    <div><label className="label">Instructions * <span className="font-normal normal-case text-slate-500">– one instruction per line</span></label><textarea name="patientInstructions" rows={8} className="input" required defaultValue={e.patient_instructions ?? ""} /></div>
                    <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
                      <div><label className="label">SMS line</label><input name="patientSms" className="input" maxLength={200} defaultValue={e.patient_sms ?? ""} /></div>
                      <div><label className="label">Arrive early (min) *</label><input name="arriveEarlyMin" type="number" min={0} max={180} className="input" required defaultValue={e.arrive_early_min} /></div>
                    </div>
                    <SubmitButton>Save as draft</SubmitButton></ActionForm></Modal>}
                {canApprove && e.patient_instructions_status !== "APPROVED" && <ActionForm action={approveExamInstructionsAction} className="mt-1"><input type="hidden" name="id" value={e.id} /><SubmitButton className="btn-primary btn-sm">Approve</SubmitButton></ActionForm>}
              </td>
            </tr>))}</tbody>
        </table>
      </Card>
    </div>
  );
}
