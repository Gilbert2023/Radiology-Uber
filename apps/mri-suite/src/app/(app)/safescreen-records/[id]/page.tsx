import Link from "next/link";
import { ClipboardList, Camera, ScrollText, PenLine } from "lucide-react";
import { requireActor, auditView } from "@/server/auth";
import { getRecord } from "@/server/services/safescreen";
import { NotFoundError } from "@/server/errors";
import { notFound } from "next/navigation";
import { PageHeader, Card, MapBadge, DL, Notice, Badge } from "@/components/ui";
import { fmtDateTime } from "@/lib/time";
import { SS_STATUS, SS_OVERALL, SS_TIER } from "@/lib/safescreen";

export const metadata = { title: "SafeScreen Record" };
const ANSWER: Record<string, string> = { yes: "Answered YES", mention: "Written on form", unclear: "Unclear / blank", no: "Answered NO (low confidence)", missing: "Not on form" };

export default async function SafeScreenRecord({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("screening.view");
  const { id } = await params;
  let r;
  try { r = await getRecord(actor, id); } catch (e) { if (e instanceof NotFoundError) notFound(); throw e; }
  await auditView(actor, "safescreen", id);
  const so = r.signoff as any;
  const flags = (r.flags as any[]) ?? [];
  const verified = (r.verified ?? {}) as Record<string, { by: string; at: string }>;
  const open = ["pending", "screened", "hold"].includes(r.status);
  return (
    <div>
      <PageHeader title={`SafeScreen ${r.accession_no}`} icon={ClipboardList} crumbs={[{ label: "SafeScreen Records", href: "/safescreen-records" }]}
        description={`Record ${r.id} · captured ${fmtDateTime(r.captured_at)} by ${r.captured_by_name} (${r.captured_by_role})`}
        actions={open && actor.permissions.has("safescreen.capture") ? <a className="btn-primary" href="/safescreen/"><Camera className="h-4 w-4" />Open SafeScreen</a> : null} />
      {open && r.status === "screened" && <Notice tone="warning" className="mb-4" title="Awaiting MRSO sign-off">Open SafeScreen → Records → this form → “Open for sign-off”. Only authorised MR safety personnel can sign.</Notice>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Summary" className="lg:col-span-1">
          <DL cols={1} items={[
            ["Status", <MapBadge key="s" map={SS_STATUS} value={r.status} />],
            ["Screening result", <MapBadge key="o" map={SS_OVERALL} value={r.overall} fallback="Not screened yet" />],
            ["Accession", r.appointment_id ? <Link key="a" className="font-medium text-accent-700 hover:underline" href={`/appointments/${r.appointment_id}`}>{r.accession_no} (open appointment)</Link> : <span key="a">{r.accession_no} <span className="text-xs text-slate-500">(no matching appointment)</span></span>],
            ["Examination", `${r.exam || "—"}${r.contrast ? " · contrast planned" : ""}`],
            ["Age / sex", `${r.patient_age ?? "—"} / ${r.patient_sex ?? "—"}`],
            ["Scanner", r.scanner || "—"],
            ["Captured by", `${r.captured_by_name} (${r.captured_by_role}) · ${fmtDateTime(r.captured_at)}`],
            ["Screened by", r.screened_by_name ? `${r.screened_by_name} · ${fmtDateTime(r.screened_at)}` : "—"],
          ]} />
        </Card>
        <Card title="MRSO sign-off" icon={PenLine} className="lg:col-span-2">
          {so ? (
            <div className="space-y-3 text-sm">
              <DL items={[
                ["Decision", <MapBadge key="d" map={SS_STATUS} value={r.decision} />],
                ["Signed by", `${r.signed_by_name} · ${fmtDateTime(r.signed_at)}`],
                ["Verbal re-check", so.verbalCheck ? "Done" : "Not recorded"],
                ["Conditions", so.conditions ? `${so.conditions.sar ?? ""}; B1+rms ≤ ${so.conditions.b1 || "—"} µT; SFG ${so.conditions.sfg || "—"} T/m; max ${so.conditions.time || "—"} min` : "—"],
              ]} />
              <div><div className="label">Notes</div><p className="whitespace-pre-wrap">{so.notes || "—"}</p></div>
              {so.signature && <div><div className="label">Signature</div>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={so.signature} alt="MRSO signature" className="h-20 rounded border border-slate-200 bg-white" /></div>}
            </div>
          ) : <p className="text-sm text-slate-500">Not signed off yet.</p>}
        </Card>
      </div>
      <Card className="mt-4" title={`Flags (${flags.length})`} bodyClass="p-0">
        {flags.length === 0 ? <p className="p-4 text-sm text-slate-500">{r.overall ? "No flags were raised. A verbal re-check is still required." : "The form has not been screened yet."}</p> : (
          <table className="table"><thead><tr><th>Tier</th><th>Item</th><th>Text found on the form</th><th>MRSO check</th><th>Verified</th></tr></thead>
            <tbody>{flags.map((f, i) => { const v = verified[`${f.tier}:${f.title}`]; return (
              <tr key={i}><td><MapBadge map={SS_TIER} value={f.tier} /></td><td className="font-medium">{f.title}<div className="text-xs text-slate-500">{ANSWER[f.answer] ?? f.answer}{f.note ? ` · ${f.note}` : ""}</div></td>
                <td className="italic">{f.answer === "missing" ? "—" : [f.evidence, ...(f.also ?? [])].join(" / ")}</td><td className="text-xs">{f.check}</td>
                <td>{v ? <Badge className="bg-green-50 text-green-800 ring-green-300">✓ {v.by}</Badge> : "—"}</td></tr>); })}</tbody></table>
        )}
      </Card>
      <Card className="mt-4" title={`Form photos (${r.pages.length})`} icon={Camera}>
        {r.pages.length === 0 ? <p className="text-sm text-slate-500">No photos uploaded yet.</p> : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {r.pages.map((p: any) => (
              <a key={p.id} href={`/api/safescreen/pages/${p.id}`} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/safescreen/pages/${p.id}`} alt={`Page ${p.page_no}`} className="h-72 w-full object-contain bg-slate-50" />
                <div className="px-3 py-2 text-xs text-slate-600">Page {p.page_no} · {Math.round(p.size_bytes / 1024)} KB · {p.quality?.grade ?? "—"} quality</div>
              </a>))}
          </div>
        )}
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Text read from the form" bodyClass="p-0">
          <ol className="max-h-96 overflow-auto text-sm">{(r.lines as any[]).map((l, i) => <li key={i} className={`flex gap-3 border-b border-slate-100 px-3 py-1.5 ${l.conf < 60 ? "bg-amber-50" : ""}`}><span className="w-6 shrink-0 text-right text-slate-400">{i + 1}</span><span>{l.text}</span>{l.conf != null && <span className="ml-auto text-xs text-slate-400">{Math.round(l.conf)}%</span>}</li>)}</ol>
        </Card>
        <Card title="Audit trail" icon={ScrollText} bodyClass="p-0">
          <table className="table"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>
              {r.trail.map((t: any, i: number) => <tr key={"s" + i}><td className="whitespace-nowrap">{fmtDateTime(t.at)}</td><td>{t.username ?? "—"}</td><td>{t.action.replace("safescreen.", "").replace(/_/g, " ")}{t.details?.status ? ` → ${SS_STATUS[t.details.status]?.label ?? t.details.status}` : ""}</td></tr>)}
            </tbody></table>
          {(r.device_audit as any[]).length > 0 && <details className="p-3 text-xs text-slate-600"><summary className="cursor-pointer">Steps recorded on the phone ({(r.device_audit as any[]).length})</summary><ul className="mt-2 space-y-1">{(r.device_audit as any[]).map((a, i) => <li key={i}>{fmtDateTime(a.at)} – {a.by}: {a.action}</li>)}</ul></details>}
        </Card>
      </div>
    </div>
  );
}
