import { NextResponse } from "next/server";
import { withActor } from "@/server/apiHandler";
import { getPageFile } from "@/server/services/safescreen";
import { getObject } from "@/server/storage";
import { audit } from "@/server/audit";

/** Serve a form photo to signed-in staff with screening access (never public). */
export const GET = withActor<{ params: Promise<{ pageId: string }> }>(async (actor, _req, { params }) => {
  const { pageId } = await params;
  const p = await getPageFile(actor, pageId);
  const buf = await getObject(p.stored_name);
  await audit(undefined, actor, "safescreen.page_view", "safescreen", p.record_id, { pageId });
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
});
