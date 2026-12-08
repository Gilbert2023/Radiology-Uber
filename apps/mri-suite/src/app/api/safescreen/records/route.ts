import { withActor } from "@/server/apiHandler";
import { listRecords, saveRecord, STATUS_LABEL } from "@/server/services/safescreen";

export const GET = withActor(async (actor, req) => {
  const u = new URL(req.url).searchParams;
  const rows = await listRecords(actor, { q: u.get("q") || undefined, status: u.get("status") || undefined, from: u.get("from") || undefined, to: u.get("to") || undefined, limit: Number(u.get("limit")) || 300 });
  return { records: rows.map((r) => ({ ...r, statusLabel: STATUS_LABEL[r.status] })) };
});

export const POST = withActor(async (actor, req) => {
  const row = await saveRecord(actor, await req.json());
  return { ok: true, id: row.id, status: row.status, appointmentId: row.appointment_id, updatedAt: row.updated_at };
});
