import { notFound } from "next/navigation";
import Link from "next/link";
import { FileText, MessageCircle, MessageSquare } from "lucide-react";
import { requireActor } from "@/server/auth";
import { one } from "@/lib/db";
import { getBlocks, getExamInstructions } from "@/server/services/instructions";
import { getHospital } from "@/server/settings";
import { audit } from "@/server/audit";
import { composeInstructions, lines, smsText } from "@/lib/instructions";
import { fmtLongDate, fmtTime, localDate, ageFromDob } from "@/lib/time";
import { PageHeader, Card, Notice } from "@/components/ui";
import { PrintButton } from "@/components/client/misc";
import { CopyButton } from "@/components/client/CopyButton";
import { HospitalLogo } from "@/components/brand";

export const metadata = { title: "Patient preparation instructions" };
export const dynamic = "force-dynamic";

/** Ghana numbers: 0XXXXXXXXX → 233XXXXXXXXX for WhatsApp links. */
const intl = (p: string) => { const d = p.replace(/\D/g, ""); return d.startsWith("0") ? "233" + d.slice(1) : d; };

export default async function Instructions({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("appointments.view");
  const { id } = await params;
  const a = await one(`SELECT a.*, p.full_name, p.mrn, p.mrn_is_local, p.phone, p.dob::text AS dob, p.dob_estimated, s.name AS scanner FROM appointments a
      JOIN patients p ON p.id = a.patient_id JOIN scanners s ON s.id = a.scanner_id WHERE a.id = $1`, [id]);
  if (!a) notFound();
  const [exams, blocks, h] = await Promise.all([getExamInstructions([a.exam_type_id, ...(a.additional_exam_type_ids ?? [])]), getBlocks(), getHospital()]);
  const c = composeInstructions(exams, blocks, a.contrast);
  const date = localDate(a.scheduled_start), time = fmtTime(a.scheduled_start);
  const arrive = fmtTime(new Date(new Date(a.scheduled_start).getTime() - c.arriveEarly * 60000));
  const hospital = h?.name ?? "The Bank Hospital";
  const sms = smsText({ hospital, patientName: a.full_name, exams, blocks, contrast: a.contrast, when: `${fmtLongDate(date)} at ${time}`, phone: h?.phone });
  await audit(undefined, actor, "appointment.instructions_view", "appointment", id, {});
  const Section = ({ title, body }: { title: string; body: string | null }) => (
    <section className="mt-5 break-inside-avoid"><h3 className="text-base font-bold text-brand-900">{title}</h3>
      <ul className="ml-5 mt-1 list-disc space-y-1 text-[15px] leading-snug">{lines(body).map((l, i) => <li key={i}>{l}</li>)}</ul></section>);
  return (
    <div>
      <div className="no-print">
        <PageHeader title="Patient preparation instructions" icon={FileText} description={`${a.full_name} · ${a.accession_no}`}
          crumbs={[{ label: "Appointments", href: "/appointments" }, { label: a.accession_no, href: `/appointments/${id}` }, { label: "Instructions" }]}
          actions={<PrintButton label="Print sheet" />} />
        {!c.approved && <Notice tone="warning" className="mb-4" title="Draft instructions">Some of this text has not yet been approved by the MRI unit (Patient Preparation → Patient instructions). Check it before giving it to the patient.</Notice>}
        <Card title="Send by SMS or WhatsApp" className="mb-4">
          <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200">{sms}</p>
          <p className="mt-1 text-xs text-slate-500">{sms.length} characters{sms.length > 160 ? ` (${Math.ceil(sms.length / 153)} SMS parts)` : ""} · opens on this device – messages are sent from your phone or WhatsApp account.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton text={sms} label="Copy message" />
            {a.phone && <a className="btn-secondary" href={`sms:${a.phone.replace(/\s/g, "")}?body=${encodeURIComponent(sms)}`}><MessageSquare className="h-4 w-4" />Send SMS</a>}
            {a.phone && <a className="btn-secondary" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${intl(a.phone)}?text=${encodeURIComponent(sms)}`}><MessageCircle className="h-4 w-4" />Send on WhatsApp</a>}
            {!a.phone && <span className="text-sm text-amber-700">No phone number on record.</span>}
          </div>
        </Card>
      </div>

      <article className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-sm print:max-w-none print:border-0 print:p-0 print:shadow-none" aria-label="Instruction sheet">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <HospitalLogo size="md" />
          <div className="text-right text-xs text-slate-600"><div className="font-semibold uppercase tracking-wide">Radiology · MRI Unit</div>{h?.phone && <div>Tel: {h.phone}</div>}{h?.address && <div>{h.address}</div>}</div>
        </header>
        <h2 className="mt-4 text-xl font-extrabold text-brand-900">Your MRI appointment – how to prepare</h2>
        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-[15px] sm:grid-cols-2">
          <div><dt className="inline font-semibold">Patient: </dt><dd className="inline">{a.full_name}{a.dob ? ` (${ageFromDob(a.dob)} yrs)` : ""}</dd></div>
          <div><dt className="inline font-semibold">Number: </dt><dd className="inline">{a.mrn}</dd></div>
          <div className="sm:col-span-2"><dt className="inline font-semibold">Examination: </dt><dd className="inline">{exams.map((e) => e.name).join(" + ")}{a.contrast ? " (with contrast)" : ""}</dd></div>
          <div className="sm:col-span-2"><dt className="inline font-semibold">Date and time: </dt><dd className="inline">{fmtLongDate(date)} at {time}</dd></div>
        </dl>
        <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-lg font-bold text-amber-900 ring-1 ring-amber-200 print:ring-amber-400">Please arrive by {arrive} ({c.arriveEarly} minutes before your appointment).</p>
        {c.specific.map((e) => <Section key={e.id} title={`Preparation for ${e.name}`} body={e.patient_instructions} />)}
        {c.specific.length === 0 && <section className="mt-5"><h3 className="text-base font-bold text-brand-900">Preparation for your scan</h3><p className="mt-1 text-[15px]">No special preparation is needed for this examination.</p></section>}
        {c.contrast && <Section title={c.contrast.title} body={c.contrast.body} />}
        {c.general && <Section title={c.general.title} body={c.general.body} />}
        <p className="mt-6 border-t border-slate-200 pt-3 text-sm">If you cannot come, or have any questions, please call the MRI unit{h?.phone ? ` on ${h.phone}` : ""} before your appointment.</p>
        {!c.approved && <p className="mt-2 text-[10px] uppercase tracking-widest text-slate-400">Draft instructions – pending MRI unit approval</p>}
      </article>
      <p className="no-print mt-4 text-center text-sm"><Link className="link" href={`/appointments/${id}`}>Back to appointment</Link></p>
    </div>
  );
}
