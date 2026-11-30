import Link from "next/link";
import { MessageSquareHeart, QrCode } from "lucide-react";
import { requireActor } from "@/server/auth";
import { surveyStats } from "@/server/services/survey";
import { SURVEY_DOMAINS, ALL_ITEMS, SURVEY_VERSION } from "@/lib/survey";
import { PageHeader, Card, StatCard, Notice, EmptyState, Bar } from "@/components/ui";
import { PeriodFilter, resolvePeriod } from "@/components/PeriodFilter";
import { Lines } from "@/components/client/charts";
import { fmtDateTime } from "@/lib/time";

export const metadata = { title: "Patient Satisfaction" };
export const dynamic = "force-dynamic";
const f2 = (v: number | null) => (v === null ? "—" : v.toFixed(2));

export default async function Feedback({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireActor("feedback.view");
  const sp = await searchParams;
  const p = resolvePeriod(sp, 90);
  const s = await surveyStats(p.from, p.to);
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
        </div>
      </>}
      <Notice className="mt-4" title="About this survey">{SURVEY_VERSION}. Draft instrument built on the domains used by international patient-experience surveys (access, information, waiting, safety explanation, comfort, respect and dignity, environment, overall rating, likelihood to recommend). Pilot it and check reliability before using results for formal performance targets. Comments are written by the public – read them as feedback, not as verified facts.</Notice>
    </div>
  );
}
