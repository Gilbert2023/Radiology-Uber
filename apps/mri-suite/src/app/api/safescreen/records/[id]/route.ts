import { withActor } from "@/server/apiHandler";
import { getRecord, toClient } from "@/server/services/safescreen";
import { audit } from "@/server/audit";

export const GET = withActor<{ params: Promise<{ id: string }> }>(async (actor, _req, { params }) => {
  const { id } = await params;
  const r = await getRecord(actor, id);
  await audit(undefined, actor, "record.view", "safescreen", id);
  return { record: toClient(r) };
});
