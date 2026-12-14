"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, UserPlus } from "lucide-react";
import { ActionForm, SubmitButton } from "./forms";
import type { ActionResult } from "@/server/action";
import { ageFromDob, localDate } from "@/lib/time";
import { composeInstructions, prepNote, lines, type InstructionBlock } from "@/lib/instructions";

interface Opt { id: string; [k: string]: any }
interface Patient { id: string; mrn: string; full_name: string; dob: string; sex: string; implant_count?: number }

export function PatientPicker({ initial, name = "patientId" }: { initial?: Patient | null; name?: string }) {
  const [sel, setSel] = useState<Patient | null>(initial ?? null);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Patient[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) { setRes([]); return; }
    const c = new AbortController();
    const t = setTimeout(() => fetch(`/api/patients/search?q=${encodeURIComponent(q)}`, { signal: c.signal }).then((r) => r.json()).then(setRes).catch(() => {}), 250);
    return () => { clearTimeout(t); c.abort(); };
  }, [q]);
  if (sel) return (
    <div className="flex items-center justify-between rounded-lg border border-accent-300 bg-accent-50 px-3 py-2 text-sm">
      <input type="hidden" name={name} value={sel.id} />
      <div><div className="font-semibold">{sel.full_name}</div><div className="text-xs text-slate-600">{sel.mrn} · DOB {sel.dob} · {sel.sex.toLowerCase()}{sel.implant_count ? ` · ${sel.implant_count} implant(s) on record` : ""}</div></div>
      <button type="button" className="btn-ghost btn-sm" onClick={() => setSel(null)}>Change</button>
    </div>
  );
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
      <input className="input pl-9" placeholder="Search by name, MRN or phone (min 2 characters)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search patient" />
      {res.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lift">
          {res.map((p) => (
            <li key={p.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { setSel(p); setQ(""); setRes([]); }}>
              <span className="font-medium">{p.full_name}</span> <span className="text-xs text-slate-500">{p.mrn} · DOB {p.dob}</span></button></li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && res.length === 0 && <p className="mt-1 text-xs text-slate-500">No match. <Link href="/patients/new" className="link inline-flex items-center gap-1"><UserPlus className="h-3 w-3" />Register a new patient</Link></p>}
    </div>
  );
}

export function AppointmentForm({ action, examTypes, scanners, radiographers, initial, patient, submitLabel, isEdit, regions, blocks = [] }: {
  action: (p: ActionResult | null, fd: FormData) => Promise<ActionResult>; examTypes: Opt[]; scanners: Opt[]; radiographers: Opt[];
  initial: Record<string, any>; patient?: Patient | null; submitLabel: string; isEdit?: boolean; regions: Record<string, string>; blocks?: InstructionBlock[];
}) {
  const [examIds, setExamIds] = useState<string[]>(initial.examTypeIds ?? (initial.examTypeId ? [initial.examTypeId] : []));
  const [examQuery, setExamQuery] = useState("");
  const selected = examIds.map((id) => examTypes.find((e) => e.id === id)).filter(Boolean) as Opt[];
  const [duration, setDuration] = useState<string>(initial.durationMin ?? "");
  const [durationTouched, setDurationTouched] = useState<boolean>(!!initial.durationMin);
  const [contrast, setContrast] = useState<boolean>(!!initial.contrast);
  const [regionList, setRegionList] = useState<string[]>(initial.bodyRegions ?? (initial.bodyRegion ? [initial.bodyRegion] : []));
  const [regionsTouched, setRegionsTouched] = useState<boolean>(!!isEdit);
  const [renal, setRenal] = useState<string>(initial.renalTestStatus ?? (initial.contrast ? "PENDING" : "NOT_REQUIRED"));
  const [implant, setImplant] = useState<string>(initial.implantDeclared ?? "NO");
  const [prepGiven, setPrepGiven] = useState<boolean>(!!initial.prepInstructionsGiven);
  const [note, setNote] = useState<string>(initial.prepInstructionsNote ?? "");
  const [noteTouched, setNoteTouched] = useState<boolean>(!!initial.prepInstructionsNote);
  // A contrast examination always needs the renal function test tracked.
  const setContrastAndRenal = (c: boolean) => { setContrast(c); if (c && renal === "NOT_REQUIRED") setRenal("PENDING"); if (!c) setRenal("NOT_REQUIRED"); };
  const toggleExam = (id: string) => {
    const next = examIds.includes(id) ? examIds.filter((x) => x !== id) : [...examIds, id];
    setExamIds(next);
    const ex = next.map((x) => examTypes.find((e) => e.id === x)).filter(Boolean) as Opt[];
    if (!durationTouched) setDuration(ex.length ? String(Math.min(240, ex.reduce((t, e) => t + e.default_duration_min, 0))) : "");
    if (!regionsTouched) setRegionList([...new Set(ex.map((e) => e.body_region as string))]);
    const added = examTypes.find((e) => e.id === id);
    if (!examIds.includes(id) && added?.contrast_default) setContrastAndRenal(true);
  };
  const toggleRegion = (r: string) => { setRegionsTouched(true); setRegionList(regionList.includes(r) ? regionList.filter((x) => x !== r) : [...regionList, r]); };
  // Preparation note follows the selected examinations until the user edits it.
  useEffect(() => { if (!noteTouched) setNote(selected.length ? prepNote(selected as any, contrast) : ""); }, [examIds.join(","), contrast]); // eslint-disable-line react-hooks/exhaustive-deps
  const ins = composeInstructions(selected as any, blocks, contrast);
  const shown = examTypes.filter((e) => !examQuery.trim() || `${e.name} ${e.code}`.toLowerCase().includes(examQuery.trim().toLowerCase()));
  return (
    <ActionForm action={action} className="space-y-5">
      {isEdit && <input type="hidden" name="id" value={initial.id} />}
      <fieldset className="card card-pad">
        <legend className="section-title px-1">Patient</legend>
        {isEdit ? <><input type="hidden" name="patientId" value={patient!.id} /><div className="text-sm font-semibold">{patient!.full_name} <span className="font-normal text-slate-500">({patient!.mrn})</span></div></> : (
          <div className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2"><label className="label" htmlFor="patientName">Patient name *</label><input id="patientName" name="patientName" className="input" required defaultValue={patient?.full_name ?? ""} autoComplete="off" /></div>
            <div><label className="label" htmlFor="patientMrn">Patient number <span className="font-normal normal-case text-slate-500">(if known)</span></label><input id="patientMrn" name="patientMrn" className="input" defaultValue={patient?.mrn ?? ""} placeholder="Hospital number" autoComplete="off" /></div>
            <div><label className="label" htmlFor="patientAge">Age (years) *</label><input id="patientAge" name="patientAge" type="number" inputMode="numeric" min={0} max={120} step={1} className="input" required placeholder="e.g. 45 (0 for babies)" defaultValue={patient?.dob ? ageFromDob(patient.dob) : ""} /></div>
            <div><label className="label" htmlFor="patientSex">Sex *</label><select id="patientSex" name="patientSex" className="input" required defaultValue={patient?.sex ?? ""}><option value="" disabled>Select…</option><option value="FEMALE">Female</option><option value="MALE">Male</option><option value="OTHER">Other</option><option value="UNKNOWN">Unknown</option></select></div>
            <div><label className="label" htmlFor="patientPhone">Phone number *</label><input id="patientPhone" name="patientPhone" type="tel" inputMode="tel" className="input" required pattern="[+0-9 ()\-]{9,20}" title="Phone number, e.g. 024 123 4567 or +233 24 123 4567" placeholder="024 123 4567" autoComplete="off" /></div>
            <p className="text-xs text-slate-500 md:col-span-3">Type the details from the hospital's main system. If the patient number already exists here, that patient record is used; a different name or age for that number is rejected so patients are not mixed up. Without a patient number, an MRI number (MRI-…) is given automatically.</p>
          </div>
        )}
      </fieldset>
      <fieldset className="card card-pad grid gap-4 md:grid-cols-2">
        <legend className="section-title px-1">Examination request</legend>
        <div className="md:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="label mb-0">Requested MRI examination(s) * <span className="font-normal text-slate-500">– tick every part the patient is having</span></span>
            {selected.length > 0 && <span className="text-xs text-slate-500">{selected.length} selected · first ticked is the main examination</span>}</div>
          {examIds.map((id) => <input key={id} type="hidden" name="examTypeIds[]" value={id} />)}
          {selected.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2" aria-label="Selected examinations">
              {selected.map((e, i) => <button key={e.id} type="button" onClick={() => toggleExam(e.id)} className="inline-flex items-center gap-1 rounded-full bg-accent-50 px-3 py-1 text-xs font-semibold text-accent-800 ring-1 ring-accent-200 hover:bg-accent-100" title="Remove">
                {i + 1}. {e.name}<span aria-hidden className="ml-1 text-slate-500">×</span><span className="sr-only">remove</span></button>)}
            </div>)}
          <input className="input mt-2" placeholder="Filter examinations…" value={examQuery} onChange={(e) => setExamQuery(e.target.value)} aria-label="Filter examinations" />
          <div className="mt-2 grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2" role="group" aria-label="Examinations">
            {shown.map((e) => (
              <label key={e.id} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-50 has-[:checked]:bg-accent-50">
                <input type="checkbox" className="mt-0.5 h-4 w-4" checked={examIds.includes(e.id)} onChange={() => toggleExam(e.id)} />
                <span>{e.name} <span className="text-xs text-slate-500">({e.default_duration_min} min{e.contrast_default ? ", contrast" : ""})</span></span>
              </label>))}
            {shown.length === 0 && <p className="px-2 py-1 text-sm text-slate-500">No examination matches.</p>}
          </div>
          {selected.filter((e) => e.prep_name).map((e) => <p key={e.id} className="mt-1 text-xs text-slate-500">{e.name} – preparation protocol: {e.prep_name}{e.prep_status !== "APPROVED" ? " (draft – pending departmental approval)" : ""}</p>)}
        </div>
        <div className="md:col-span-2"><span className="label">Body region(s) <span className="font-normal text-slate-500">– filled from the examinations; change if needed</span></span>
          <div className="mt-1 flex flex-wrap gap-2" role="group" aria-label="Body regions">
            {Object.entries(regions).map(([k, v]) => (
              <label key={k} className="flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1 text-sm has-[:checked]:border-accent-400 has-[:checked]:bg-accent-50">
                <input type="checkbox" name="bodyRegions[]" value={k} className="h-3.5 w-3.5" checked={regionList.includes(k)} onChange={() => toggleRegion(k)} />{v}</label>))}
          </div></div>
        <div className="md:col-span-2">
          <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="contrast" checked={contrast} onChange={(e) => setContrastAndRenal(e.target.checked)} className="h-4 w-4 rounded border-slate-300 text-accent-600" /> Contrast required</label>
          <p className="mt-1 text-xs text-slate-500">{contrast ? "The renal function test is recorded below. The contrast given is documented during or after the scan." : "Leave unticked if no contrast is planned. Contrast can still be added during the scan if it becomes necessary."}</p>
        </div>
        <div className="md:col-span-2"><label className="label">Clinical indication</label><textarea name="clinicalIndication" className="input" rows={2} defaultValue={initial.clinicalIndication ?? ""} /></div>
        <div><label className="label">Referring doctor</label><input name="referringDoctor" className="input" defaultValue={initial.referringDoctor ?? ""} /></div>
        <div><label className="label">Referring department</label><input name="referringDepartment" className="input" defaultValue={initial.referringDepartment ?? ""} list="depts" />
          <datalist id="depts">{["Neurology", "Orthopaedics", "General Surgery", "Internal Medicine", "Obstetrics & Gynaecology", "Urology", "Cardiology", "ENT", "Emergency Department", "Oncology", "Family Medicine", "Gastroenterology"].map((d) => <option key={d} value={d} />)}</datalist></div>
        <div><label className="label">Patient type</label>
          <select name="patientType" className="input" defaultValue={initial.patientType ?? "OUTPATIENT"}><option value="OUTPATIENT">Outpatient</option><option value="INPATIENT">Inpatient</option><option value="EMERGENCY">Emergency</option></select></div>
        <div><label className="label">Priority *</label>
          <select name="priority" className="input" defaultValue={initial.priority ?? "ROUTINE"}><option value="ROUTINE">Routine</option><option value="URGENT">Urgent</option><option value="EMERGENCY">Emergency</option></select></div>
      </fieldset>
      <fieldset className="card card-pad grid gap-4 md:grid-cols-3">
        <legend className="section-title px-1">Before the appointment</legend>
        <div className="md:col-span-3"><label className="label" htmlFor="requestedBy">Requested by / booked on behalf of</label>
          <input id="requestedBy" name="requestedBy" className="input" defaultValue={initial.requestedBy ?? ""} placeholder="e.g. ward nurse, referring clinic, phone call from patient" />
          <p className="mt-1 text-xs text-slate-500">Your own name is recorded automatically as the person who scheduled it.</p></div>
        <label className="flex items-center gap-2 self-start text-sm"><input type="checkbox" name="prepInstructionsGiven" checked={prepGiven} onChange={(e) => setPrepGiven(e.target.checked)} className="h-4 w-4" />Preparation instructions given to patient</label>
        <div className="md:col-span-2"><label className="label" htmlFor="prepInstructionsNote">Preparation note <span className="font-normal normal-case text-slate-500">– filled from the examinations; edit if needed</span></label>
          <textarea id="prepInstructionsNote" name="prepInstructionsNote" rows={2} className="input" value={note} onChange={(e) => { setNoteTouched(true); setNote(e.target.value); }} placeholder="Select the examination(s) first" /></div>
        {selected.length > 0 && (
          <details className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-sm md:col-span-3" open>
            <summary className="cursor-pointer font-semibold text-brand-900">Preparation to tell the patient {!ins.approved && <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-900">Draft – awaiting approval</span>}</summary>
            <p className="mt-2 font-semibold">Arrive {ins.arriveEarly} minutes before the appointment time.</p>
            {ins.specific.map((e) => <div key={e.id} className="mt-2"><div className="font-semibold">{e.name}</div><ul className="ml-5 list-disc">{lines(e.patient_instructions).map((l, i) => <li key={i}>{l}</li>)}</ul></div>)}
            {ins.specific.length === 0 && <p className="mt-2">No special preparation for {selected.length > 1 ? "these examinations" : "this examination"}.</p>}
            {ins.contrast && <div className="mt-2"><div className="font-semibold">{ins.contrast.title}</div><ul className="ml-5 list-disc">{lines(ins.contrast.body).map((l, i) => <li key={i}>{l}</li>)}</ul></div>}
            {ins.general && <div className="mt-2"><div className="font-semibold">{ins.general.title}</div><ul className="ml-5 list-disc">{lines(ins.general.body).map((l, i) => <li key={i}>{l}</li>)}</ul></div>}
            <p className="mt-2 text-xs text-slate-500">After booking, print the instruction sheet or send it by SMS / WhatsApp from the appointment page.</p>
          </details>
        )}
        {contrast ? <>
          <div><label className="label" htmlFor="renalTestStatus">Renal function test *</label>
            <select id="renalTestStatus" name="renalTestStatus" className="input" value={renal === "NOT_REQUIRED" ? "PENDING" : renal} onChange={(e) => setRenal(e.target.value)}>
              <option value="PENDING">Pending – result not yet available</option><option value="READY">Ready – result available</option>
            </select><p className="mt-1 text-xs text-slate-500">Needed because contrast is required.</p></div>
          <div><label className="label" htmlFor="renalTestResult">Result{renal === "READY" ? " *" : ""}</label><input id="renalTestResult" name="renalTestResult" className="input" defaultValue={initial.renalTestResult ?? ""} placeholder="e.g. eGFR 85 / creatinine 80" /></div>
          <div><label className="label" htmlFor="renalTestDate">Test date</label><input id="renalTestDate" name="renalTestDate" type="date" className="input" defaultValue={initial.renalTestDate ?? ""} /></div>
        </> : <input type="hidden" name="renalTestStatus" value="NOT_REQUIRED" />}
        <div><label className="label" htmlFor="implantDeclared">Implant / metal in body?</label>
          <select id="implantDeclared" name="implantDeclared" className="input" value={implant} onChange={(e) => setImplant(e.target.value)}>
            <option value="NO">No</option><option value="YES">Yes</option><option value="UNKNOWN">Not sure</option>
          </select></div>
        {implant !== "NO" ? <>
          <div><label className="label" htmlFor="implantType">Type of implant{implant === "YES" ? " *" : ""}</label><input id="implantType" name="implantType" className="input" list="implantTypes" defaultValue={initial.implantType ?? ""} />
            <datalist id="implantTypes">{["Pacemaker / ICD", "Cochlear implant", "Neurostimulator", "Aneurysm clip", "Vascular stent", "Heart valve", "Joint replacement (hip/knee/shoulder)", "Plates and screws", "Spinal fixation", "Dental implant", "Insulin pump", "IUD", "Metal fragment / foreign body", "Other"].map((t) => <option key={t} value={t} />)}</datalist></div>
          <div><label className="label" htmlFor="implantDetails">Details</label><input id="implantDetails" name="implantDetails" className="input" defaultValue={initial.implantDetails ?? ""} placeholder="Where, when, make/model if known" /></div>
          <p className="text-xs text-amber-700 md:col-span-3">Scanning stays locked until the implant checklist on the appointment is completed and marked “ready to proceed” by MR safety personnel.</p>
        </> : <div className="md:col-span-2" />}
      </fieldset>
      <fieldset className="card card-pad grid gap-4 md:grid-cols-3">
        <legend className="section-title px-1">Scheduling</legend>
        <div><label className="label">Preferred date</label><input type="date" name="preferredDate" className="input" defaultValue={initial.preferredDate ?? ""} /></div>
        <div><label className="label">Appointment date *</label><input type="date" name="date" className="input" required min={isEdit ? undefined : localDate()} defaultValue={initial.date} /></div>
        <div><label className="label">Time *</label><input type="time" name="time" step={300} className="input" required defaultValue={initial.time} /></div>
        <div><label className="label">Duration (minutes)</label><input type="number" name="durationMin" min={5} max={240} className="input" value={duration} onChange={(e) => { setDurationTouched(true); setDuration(e.target.value); }} placeholder="Total of the examinations" /></div>
        <div><label className="label">Scanner *</label>
          <select name="scannerId" className="input" required defaultValue={initial.scannerId ?? scanners[0]?.id}>{scanners.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.field_strength_t}T){s.status !== "AVAILABLE" && s.status !== "IN_USE" ? ` – ${s.status.toLowerCase()}` : ""}</option>)}</select></div>
        <div><label className="label">Assigned radiographer</label>
          <select name="radiographerId" className="input" defaultValue={initial.radiographerId ?? ""}><option value="">Not yet assigned</option>{radiographers.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}</select></div>
        <div className="md:col-span-3"><label className="label">Additional notes</label><textarea name="notes" className="input" rows={2} defaultValue={initial.notes ?? ""} /></div>
        {isEdit && <div className="md:col-span-3"><label className="label">Reason for change (recorded if rescheduled)</label><input name="reason" className="input" /></div>}
      </fieldset>
      <div className="flex justify-end gap-2"><Link href={isEdit ? `/appointments/${initial.id}` : "/appointments"} className="btn-secondary">Cancel</Link><SubmitButton>{submitLabel}</SubmitButton></div>
    </ActionForm>
  );
}
