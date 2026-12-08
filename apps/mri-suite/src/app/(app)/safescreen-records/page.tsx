import Link from "next/link";
import { ClipboardList, Camera, ShieldX, Hourglass, CheckCircle2, Users } from "lucide-react";
import { requireActor } from "@/server/auth";
import { q } from "@/lib/db";
import { listRecords } from "@/server/services/safescreen";
import { audit } from "@/server/audit";
import { PageHeader, Card, StatCard, FilterBar, MapBadge, EmptyState, Notice } from "@/components/ui";
import { HospitalLogo } from "@/components/brand";
import { fmtDateTime } from "@/lib/time";
import { SS_STATUS, SS_OVERALL } from "@/lib/safescreen";

export const metadata = { title: "SafeScreen Records" };

export default async function SafeScreenRecords({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const actor = await requireActor("screening.view");
  const sp = await searchParams;
  const rows = await listRecords(actor, { q: sp.q || undefined, status: sp.status || undefined, userId: sp.user || undefined, role: sp.role || undefined, from: sp.from || undefined, to: sp.to || undefined, limit: 500 });
  const staff = await q(`SELECT DISTINCT u.id, u.full_name, r.name AS role FROM safescreen_records s JOIN users u ON u.id IN (s.captured_by, s.signed_by) JOIN roles r ON r.id=u.role_id WHERE s.hospital_id=$1 ORDER BY u.full_name`, [actor.hospitalId]);
  const roles = await q(`SELECT DISTINCT r.code, r.name FROM safescreen_records s JOIN users u ON u.id=s.captured_by JOIN roles r ON r.id=u.role_id WHERE s.hospital_id=$1 ORDER BY r.name`, [actor.hospitalId]);
  const byStaff = await q(`SELECT u.full_name, r.name AS role, count(*)::int AS captured,
      count(*) FILTER (WHERE s.overall='stop')::int AS stops
    FROM safescreen_records s JOIN users u ON u.id=s.captured_by JOIN roles r ON r.id=u.role_id
    WHERE s.hospital_id=$1 AND s.captured_at > now() - interval '30 days' GROUP BY 1,2 ORDER BY 3 DESC LIMIT 12`, [actor.hospitalId]);
  await audit(undefined, actor, "safescreen.list", "safescreen", null, { ...sp });
  const count = (s: string[]) => rows.filter((r) => s.includes(r.status)).length;
  const canCapture = actor.permissions.has("safescreen.capture");
  return (
    <div>
      <PageHeader title="SafeScreen Records" icon={ClipboardList} logo={<HospitalLogo size="sm" showName={false} />}
        description="Every paper MRI safety form captured with SafeScreen – by any radiographer, nurse or MR safety officer, on any phone – with its flags, MRSO decision and audit trail."
        actions={canCapture ? <a className="btn-primary" href="/safescreen/"><Camera className="h-4 w-4" />Capture a form</a> : null} />
      <FilterBar>
        <div><label className="label">From</label><input type="date" name="from" defaultValue={sp.from} className="input" /></div>
        <div><label className="label">To</label><input type="date" name="to" defaultValue={sp.to} className="input" /></div>
        <div><label className="label">Staff member</label><select name="user" defaultValue={sp.user ?? ""} className="input"><option value="">All staff</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name} – {s.role}</option>)}</select></div>
        <div><label className="label">Captured by role</label><select name="role" defaultValue={sp.role ?? ""} className="input"><option value="">All roles</option>{roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></div>
        <div><label className="label">Status</label><select name="status" defaultValue={sp.status ?? ""} className="input"><option value="">All</option>{Object.entries(SS_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <div><label className="label">Accession / exam / name</label><input name="q" defaultValue={sp.q} className="input" /></div>
      </FilterBar>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Forms in this view" value={rows.length} icon={ClipboardList} tone="brand" />
        <StatCard label="Awaiting MRSO / screening" value={count(["screened", "pending", "hold"])} icon={Hourglass} tone="amber" alert={count(["screened"]) > 0} />
        <StatCard label="Approved" value={count(["approved", "conditional"])} icon={CheckCircle2} tone="green" />
        <StatCard label="Do not scan" value={count(["rejected"])} icon={ShieldX} tone="red" />
      </div>
      <Card bodyClass="p-0">
        {rows.length === 0 ? <EmptyState title="No SafeScreen forms yet">Forms captured on phones appear here as soon as they upload.</EmptyState> : (
          <div className="overflow-x-auto"><table className="table">
            <thead><tr><th>Captured</th><th>Accession</th><th>Exam</th><th>Captured by</th><th>Result</th><th>Flags</th><th>Status</th><th>MRSO</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{fmtDateTime(r.captured_at)}<div className="text-xs text-slate-500">{r.id}</div></td>
                <td>{r.appointment_id ? <Link className="font-medium text-accent-700 hover:underline" href={`/appointments/${r.appointment_id}`}>{r.accession_no}</Link> : r.accession_no}</td>
                <td>{r.exam || "—"}{r.contrast ? <div className="text-xs text-slate-500">contrast</div> : null}</td>
                <td>{r.captured_by_name}<div className="text-xs text-slate-500">{r.captured_by_role}</div></td>
                <td><MapBadge map={SS_OVERALL} value={r.overall} fallback="Not screened" /></td>
                <td className="whitespace-nowrap text-xs">{r.counts ? `${r.counts.stop ?? 0} stop · ${r.counts.review ?? 0} review · ${r.counts.caution ?? 0} caution · ${r.counts.gap ?? 0} gaps` : "—"}</td>
                <td><MapBadge map={SS_STATUS} value={r.status} /></td>
                <td>{r.signed_by_name ?? "—"}{r.signed_at && <div className="text-xs text-slate-500">{fmtDateTime(r.signed_at)}</div>}</td>
                <td className="text-right"><Link className="btn-secondary btn-sm" href={`/safescreen-records/${r.id}`}>Open</Link></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </Card>
      {byStaff.length > 0 && (
        <Card className="mt-4" title="Forms captured per staff member (last 30 days)" icon={Users} bodyClass="p-0">
          <table className="table"><thead><tr><th>Staff member</th><th>Role</th><th>Forms captured</th><th>With STOP flags</th></tr></thead>
            <tbody>{byStaff.map((s) => <tr key={s.full_name + s.role}><td>{s.full_name}</td><td>{s.role}</td><td>{s.captured}</td><td>{s.stops}</td></tr>)}</tbody></table>
        </Card>
      )}
      <Notice className="mt-4">SafeScreen is decision support only – it flags, it never clears. The MRSO / radiologist makes the final decision. Signed-off forms cannot be changed.</Notice>
    </div>
  );
}
