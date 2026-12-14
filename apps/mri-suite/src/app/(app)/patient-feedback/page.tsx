import Link from "next/link";
import { MessageSquareHeart, QrCode } from "lucide-react";
import { requireActor } from "@/server/auth";
import { surveyStats, listSurveyResponses } from "@/server/services/survey";
import { SURVEY_DOMAINS, ALL_ITEMS, SURVEY_VERSION, AGREEMENT, OVERALL, AGE_BANDS, RESPONDENT, SURVEY_SEX } from "@/lib/survey";
import { PageHeader, Card, StatCard, Notice, EmptyState, Bar, Badge } from "@/components/ui";
import { PeriodFilter, resolvePeriod } from "@/components/PeriodFilter";
import { Lines } from "@/components/client/charts";
import { fmtDateTime, fmtDate } from "@/lib/time";

export const metadata = { title: "Patient Satisfaction" };
export const dynamic = "force-dynamic";
const f2 = (v: number | null) => (v === null ? "—" : v.toFixed(2));
const PT: Record<string, string> = { OUTPATIENT: "Outpatient", INPATIENT: "Inpatient", EMERGENCY: "Emergency" };
const npsGroup = (r: number | null) => r === null ? null : r >= 9 ? { label: "Promoter", cls: "bg-green-50 text-green-700 ring-green-200" }
  : r >= 7 ? { label: "Passive", cls: "bg-slate-100 text-slate-700 ring-slate-300" } : { label: "Detractor", cls: "bg-red-50 text-red-700 ring-red-200" };
const answerLabel = (v: number | undefined) => v === 0 ? "Not applicable" : AGREEMENT.find((a) => a.v === v)?.label ?? "No answer";
const answerTone = (v: number | undefined) => !v ? "text-slate-400" : v >= 4 ? "text-green-700" : v === 3 ? "text-slate-600" : "text-red-700";

export default async function Feedback({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireActor("feedback.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp, 90);
  const [s, responses] = await Promise.all([surveyStats(p.from, p.to), listSurveyResponses(p.from, p.to)]);
  const exportQs = `from=${p.from}&to=${p.to}`;
  return (
    <div>
      <PageHeader title="MRI Patient Satisfaction" icon={MessageSquareHeart} description="Anonymous responses to the patient survey (QR code / link)."
        actions={<><Link href="/patient-feedback/qr" className="btn-secondary"><QrCode className="h-4 w-4" />QR code & link</Link>
          <a href={`/api/export/survey?format=xlsx&${exportQs}`} className="btn-secondary">Excel</a><a href={`/api/export/survey?format=pdf&${exportQs}`} className="btn-secondary">PDF</a></>} />
      <PeriodFilter sp={{ preset: "", ...sp, from: p.from, to: p.toIncl }} />
      {s.responses === 0 ? (
        <EmptyState title="No responses in this period" icon={MessageSquareHeart}>Print the <Link href="/patient-feedback/qr" className="link">QR poster</Link> for the waiting area, or send the survey link to patients after their scan.</EmptyState>
      ) : <>
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Responses" value={s.responses} tone="brand" />
          <StatCard label="Overall rating" value={`${f2(s.overallMean)} / 5`} tone="accent" />
          <StatCard label="Very good / excellent" value={s.satisfiedPct === null ? "—" : `${s.satisfiedPct.toFixed(0)}%`} tone="green" />
          <StatCard label="Net Promoter Score" value={s.nps ?? "—"} tone="violet" hint={`${s.promoters} promoters · ${s.passives} passive · ${s.detractors} detractors`} />
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title="By domain (mean, 1–5)">
            <ul className="space-y-3">{SURVEY_DOMAINS.map((d) => { const m = s.domains.find((x) => x.key === d.key)?.mean ?? null; return (
              <li key={d.key}><div className="mb-1 flex justify-between text-sm"><span>{d.title}</span><span className="font-semibold tabular-nums">{f2(m)}</span></div>
                <Bar pct={m === null ? 0 : ((m - 1) / 4) * 100} tone={m !== null && m < 3.5 ? "red" : "accent"} /></li>); })}</ul>
          </Card>
          <Card title="Responses and overall rating by month"><Lines data={s.byMonth} x="month" series={[{ key: "n", label: "Responses" }, { key: "overall", label: "Overall rating" }]} /></Card>
          <Card title="By statement" className="xl:col-span-2" bodyClass="overflow-x-auto">
            <table className="table"><thead><tr><th>Statement</th><th className="text-right">Answers</th><th className="text-right">Mean</th><th className="w-48">% agree</th></tr></thead>
              <tbody>{s.items.map((i) => <tr key={i.key}><td>{ALL_ITEMS.find((x) => x.key === i.key)!.text}</td><td className="text-right tabular-nums">{i.n}</td><td className="text-right tabular-nums">{f2(i.mean)}</td>
                <td><div className="flex items-center gap-2"><Bar pct={i.agreePct ?? 0} tone={i.agreePct !== null && i.agreePct < 70 ? "amber" : "accent"} /><span className="w-10 text-right text-xs tabular-nums">{i.agreePct === null ? "—" : `${i.agreePct.toFixed(0)}%`}</span></div></td></tr>)}</tbody></table>
          </Card>
          <Card title={`Comments (${s.comments.length})`} className="xl:col-span-2">
            {s.comments.length === 0 ? <p className="text-sm text-slate-500">No written comments in this period.</p> : (
              <ul className="divide-y divide-slate-100">{s.comments.map((c, i) => (
                <li key={i} className="py-3 text-sm"><div className="text-xs text-slate-500">{fmtDateTime(c.at)}{c.overall ? ` · overall ${c.overall}/5` : ""}</div>
                  {c.liked && <p className="mt-1"><span className="font-semibold text-green-700">Did well: </span>{c.liked}</p>}
                  {c.improve && <p className="mt-1"><span className="font-semibold text-amber-700">Could improve: </span>{c.improve}</p>}</li>))}</ul>)}
          </Card>
          <Card title={`Individual responses (${responses.length})`} subtitle="Anonymous – click a response to see every answer" className="xl:col-span-2" bodyClass="p-0" id="responses">
            <div className="hidden grid-cols-[140px_1fr_110px_120px_minmax(0,2fr)] gap-3 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 md:grid">
              <span>Submitted</span><span>Respondent</span><span>Overall</span><span>Recommend</span><span>Comment</span></div>
            <ul className="divide-y divide-slate-100">{responses.map((r) => { const g = npsGroup(r.recommend); return (
              <li key={r.id}><details className="group">
                <summary className="grid cursor-pointer list-none gap-1 px-4 py-3 text-sm hover:bg-slate-50 md:grid-cols-[140px_1fr_110px_120px_minmax(0,2fr)] md:items-center md:gap-3">
                  <span className="text-xs text-slate-500">{fmtDateTime(r.submitted_at)}</span>
                  <span className="text-slate-700">{[r.respondent === "RELATIVE" ? "Relative / carer" : r.respondent === "OTHER" ? "Other" : "Patient", r.patient_type && PT[r.patient_type], r.age_band && AGE_BANDS[r.age_band]].filter(Boolean).join(" · ")}</span>
                  <span className="font-semibold">{r.overall_rating ? `${OVERALL.find((o) => o.v === r.overall_rating)?.label} (${r.overall_rating}/5)` : "—"}</span>
                  <span className="flex items-center gap-1.5"><span className="font-semibold tabular-nums">{r.recommend ?? "—"}{r.recommend !== null && "/10"}</span>{g && <Badge className={g.cls}>{g.label}</Badge>}</span>
                  <span className="truncate text-slate-600">{r.improve || r.liked_most || <span className="text-slate-400">No comment</span>}</span>
                </summary>
                <div className="space-y-4 bg-slate-50/70 px-4 py-4">
                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600">
                    <span>Visit date: <strong>{r.visit_date ? fmtDate(r.visit_date) : "—"}</strong></span>
                    <span>Completed by: <strong>{r.respondent ? RESPONDENT[r.respondent] : "—"}</strong></span>
                    <span>First MRI: <strong>{r.first_mri === null ? "—" : r.first_mri ? "Yes" : "No"}</strong></span>
                    <span>Sex: <strong>{r.sex ? SURVEY_SEX[r.sex] : "—"}</strong></span>
                    <span>Via: <strong>{r.source === "QR" ? "QR code" : r.source === "LINK" ? "Survey link" : "Kiosk"}</strong></span>
                  </div>
                  <div className="grid gap-4 lg:grid-cols-2">{SURVEY_DOMAINS.map((d) => (
                    <div key={d.key}><div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{d.title}</div>
                      <table className="w-full text-sm"><tbody>{d.items.map((it) => <tr key={it.key} className="border-t border-slate-200/70">
                        <td className="py-1.5 pr-3 text-slate-700">{it.text}</td><td className={`whitespace-nowrap py-1.5 text-right font-medium ${answerTone(r.answers?.[it.key])}`}>{answerLabel(r.answers?.[it.key])}</td></tr>)}</tbody></table></div>))}</div>
                  {(r.liked_most || r.improve) && <div className="space-y-1 text-sm">
                    {r.liked_most && <p><span className="font-semibold text-green-700">Did well: </span>{r.liked_most}</p>}
                    {r.improve && <p><span className="font-semibold text-amber-700">Could improve: </span>{r.improve}</p>}</div>}
                </div>
              </details></li>); })}</ul>
            {responses.length >= 500 && <p className="px-4 py-2 text-xs text-slate-500">Showing the latest 500 responses – narrow the date range to see older ones.</p>}
          </Card>
        </div>
      </>}
      <Notice className="mt-4" title="About this survey">{SURVEY_VERSION}. Draft instrument built on the domains used by international patient-experience surveys (access, information, waiting, safety explanation, comfort, respect and dignity, environment, overall rating, likelihood to recommend). Pilot it and check reliability before using results for formal performance targets. Comments are written by the public – read them as feedback, not as verified facts.</Notice>
    </div>
  );
}
