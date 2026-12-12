import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/server/auth";
import { getForm } from "@/server/services/forms";
import { formDocx, formPdf } from "@/server/formExport";
import { getObject } from "@/server/storage";
import { getHospital } from "@/server/settings";
import { audit } from "@/server/audit";

export const dynamic = "force-dynamic";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const slug = (s: string) => s.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "document";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; format: string }> }) {
  const a = await getActor();
  if (!a) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  if (!a.permissions.has("forms.view")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id, format } = await params;
  const f = await getForm(id);
  if (!f || (!f.is_active && !a.permissions.has("forms.manage"))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const inline = req.nextUrl.searchParams.get("inline") === "1";
  let buf: Buffer, type: string, ext: string;
  if (f.file_stored_name) {
    // Uploaded document: always served as the original file.
    buf = await getObject(f.file_stored_name); type = f.file_mime ?? "application/octet-stream"; ext = f.file_stored_name.split(".").pop()!;
  } else if (format === "pdf" || format === "docx") {
    const h = await getHospital();
    const meta = { title: f.title, version: f.version, hospital: h?.name ?? "The Bank Hospital", department: h?.department ?? "Radiology – MRI Unit" };
    buf = format === "pdf" ? await formPdf(f.body ?? "", meta) : await formDocx(f.body ?? "", meta);
    type = format === "pdf" ? "application/pdf" : DOCX; ext = format;
  } else return NextResponse.json({ error: "Unknown format" }, { status: 404 });
  await audit(undefined, a, "form.download", "mri_form", f.id, { format: ext });
  const name = `TBH-MRI-${slug(f.title)}-v${slug(f.version)}.${ext}`;
  return new NextResponse(new Uint8Array(buf), { headers: {
    "Content-Type": type, "Content-Disposition": `${inline && ext === "pdf" ? "inline" : "attachment"}; filename="${name}"`, "Cache-Control": "no-store" } });
}
