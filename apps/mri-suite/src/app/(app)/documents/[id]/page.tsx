import Link from "next/link";
import { notFound } from "next/navigation";
import { FolderOpen, FileDown, FileText, Pencil, Archive, RotateCcw } from "lucide-react";
import { requireActor } from "@/server/auth";
import { getForm } from "@/server/services/forms";
import { getHospital } from "@/server/settings";
import { PageHeader, Badge, Notice } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client/forms";
import { PrintButton } from "@/components/client/misc";
import { FormDocument } from "@/components/forms/FormDocument";
import { FORM_CATEGORIES } from "@/lib/forms";
import { logoUrl } from "@/components/brand";
import { archiveFormAction } from "../actions";
export const metadata = { title: "MRI document" };

export default async function DocumentView({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor("forms.view");
  const { id } = await params;
  const f = await getForm(id);
  const manage = actor.permissions.has("forms.manage");
  if (!f || (!f.is_active && !manage)) notFound();
  const h = await getHospital();
  const cat = FORM_CATEGORIES[f.category] ?? FORM_CATEGORIES.OTHER;
  const uploaded = !!f.file_stored_name, isPdf = f.file_mime === "application/pdf";
  return (
    <div>
      <div className="no-print">
        <PageHeader title={f.title} icon={FolderOpen} crumbs={[{ label: "MRI Documents & Forms", href: "/documents" }]}
          description={f.description ?? undefined}
          actions={<>
            {uploaded ? <a href={`/api/forms/${f.id}/file`} className="btn-primary"><FileDown className="h-4 w-4" />Download {isPdf ? "PDF" : "Word"}</a> : <>
              <a href={`/api/forms/${f.id}/pdf`} className="btn-primary"><FileDown className="h-4 w-4" />Download PDF</a>
              <a href={`/api/forms/${f.id}/docx`} className="btn-secondary"><FileText className="h-4 w-4" />Download Word</a>
              <PrintButton /></>}
            {manage && <Link href={`/documents/${f.id}/edit`} className="btn-secondary"><Pencil className="h-4 w-4" />Edit</Link>}
            {manage && <ActionForm action={archiveFormAction} confirm={f.is_active ? "Archive this document? Staff will no longer see it." : undefined}>
              <input type="hidden" name="id" value={f.id} /><input type="hidden" name="op" value={f.is_active ? "archive" : "restore"} />
              <SubmitButton className="btn-secondary">{f.is_active ? <><Archive className="h-4 w-4" />Archive</> : <><RotateCcw className="h-4 w-4" />Restore</>}</SubmitButton>
            </ActionForm>}
          </>} />
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <Badge className={cat.tone}>{cat.label}</Badge><span>Version {f.version}</span>
          {!f.is_active && <Badge className="bg-red-50 text-red-700 ring-red-200">Archived</Badge>}
        </div>
      </div>
      {uploaded ? (
        isPdf ? <iframe src={`/api/forms/${f.id}/file?inline=1`} title={f.title} className="h-[80vh] w-full rounded-xl border border-slate-200 bg-white" />
          : <Notice tone="info" title="Word document">{f.file_original_name} – Word files cannot be previewed in the browser. Use <strong>Download Word</strong> to open and print it.</Notice>
      ) : (
        <div className="rounded-xl bg-slate-200/70 p-3 sm:p-6"><FormDocument title={f.title} version={f.version} body={f.body ?? ""} hospital={h?.name} department={h?.department} logo={logoUrl()} /></div>
      )}
    </div>
  );
}
