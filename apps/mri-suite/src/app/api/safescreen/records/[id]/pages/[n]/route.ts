import { withActor } from "@/server/apiHandler";
import { savePage, MAX_PAGE_BYTES } from "@/server/services/safescreen";
import { DomainError } from "@/server/errors";

/** Upload one page photo (raw JPEG body; quality/label in the query string). */
export const PUT = withActor<{ params: Promise<{ id: string; n: string }> }>(async (actor, req, { params }) => {
  const { id, n } = await params;
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_PAGE_BYTES) throw new DomainError("Page image is larger than 4 MB.");
  const u = new URL(req.url).searchParams;
  let quality: unknown;
  try { quality = u.get("q") ? JSON.parse(u.get("q")!) : undefined; } catch { quality = undefined; }
  const row = await savePage(actor, id, Number(n), Buffer.from(await req.arrayBuffer()), { quality, label: u.get("label") || undefined });
  return { ok: true, pageId: row.id };
});
