import Link from "next/link";
import { FolderOpen, Plus, FileText, FileDown, Eye, ShieldCheck, Syringe, ClipboardList, File, Upload } from "lucide-react";
import { requireActor } from "@/server/auth";
import { listForms } from "@/server/services/forms";
import { PageHeader, EmptyState, Badge } from "@/components/ui";
import { FORM_CATEGORIES } from "@/lib/forms";
import { fmtDate } from "@/lib/time";
export const metadata = { title: "MRI Documents & Forms" };

const ICONS: Record<string, typeof FileText> = { CONSENT: ShieldCheck, CONTRAST: Syringe, PROCEDURE: ClipboardList, OTHER: File };
const ICON_TONE: Record<string, string> = { CONSENT: "bg-sky-100 text-sky-700", CONTRAST: "bg-violet-100 text-violet-700", PROCEDURE: "bg-amber-100 text-amber-700", OTHER: "bg-slate-100 text-slate-600" };

export default async function Documents({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const actor = await requireActor("forms.view");
  const sp = await searchParams;
  const manage = actor.permissions.has("forms.manage");
  const showArchived = manage && sp.archived === "1";
  const forms = await listForms(showArchived);
  return (
    <div>
      <PageHeader title="MRI Documents & Forms" icon={FolderOpen}
        description="Printable consent, contrast and procedure forms for patients to complete on arrival. Download as PDF or Word, or print straight from the preview."
        actions={manage && <Link href="/documents/new" className="btn-accent"><Plus className="h-4 w-4" />New document</Link>} />
      {manage && <div className="mb-4 text-right text-sm"><Link className="link" href={showArchived ? "/documents" : "/documents?archived=1"}>{showArchived ? "Hide archived" : "Show archived"}</Link></div>}
      {forms.length === 0 && <EmptyState title="No documents yet" icon={FolderOpen} />}
      <div className="space-y-8">
        {Object.entries(FORM_CATEGORIES).map(([cat, meta]) => {
          const list = forms.filter((f) => f.category === cat);
          if (!list.length) return null;
          const Icon = ICONS[cat];
          return (
            <section key={cat}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-500"><Icon className="h-4 w-4" />{meta.label}<span className="font-normal normal-case text-slate-400">· {list.length}</span></h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((f) => {
                  const uploaded = !!f.file_stored_name, isPdf = f.file_mime === "application/pdf";
                  return (
                    <div key={f.id} className={`card flex flex-col p-5 transition hover:shadow-md ${f.is_active ? "" : "opacity-60"}`}>
                      <div className="flex items-start gap-3">
                        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${ICON_TONE[cat]}`}><Icon className="h-5 w-5" /></div>
                        <div className="min-w-0 flex-1">
                          <Link href={`/documents/${f.id}`} className="block font-semibold leading-snug text-slate-900 hover:text-brand-700">{f.title}</Link>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span>v{f.version}</span><span>·</span>
                            {uploaded ? <Badge className="bg-slate-100 text-slate-700 ring-slate-300">{isPdf ? "Uploaded PDF" : "Uploaded Word"}</Badge> : <Badge className={meta.tone}>Printable form</Badge>}
                            {!f.is_active && <Badge className="bg-red-50 text-red-700 ring-red-200">Archived</Badge>}
                          </div>
                        </div>
                      </div>
                      {f.description && <p className="mt-3 line-clamp-3 text-sm text-slate-600">{f.description}</p>}
                      <div className="mt-auto pt-4">
                        <div className="mb-3 text-[11px] text-slate-400">Updated {fmtDate(f.updated_at)}{f.updated_by_name ? ` · ${f.updated_by_name}` : ""}</div>
                        <div className="flex flex-wrap gap-2">
                          <Link href={`/documents/${f.id}`} className="btn-secondary !px-3 !py-1.5 text-xs"><Eye className="h-3.5 w-3.5" />{uploaded ? "Open" : "Preview"}</Link>
                          {uploaded ? <a href={`/api/forms/${f.id}/file`} className="btn-secondary !px-3 !py-1.5 text-xs"><FileDown className="h-3.5 w-3.5" />Download</a> : <>
                            <a href={`/api/forms/${f.id}/pdf`} className="btn-secondary !px-3 !py-1.5 text-xs"><FileDown className="h-3.5 w-3.5 text-red-600" />PDF</a>
                            <a href={`/api/forms/${f.id}/docx`} className="btn-secondary !px-3 !py-1.5 text-xs"><FileText className="h-3.5 w-3.5 text-blue-600" />Word</a></>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      {manage && <p className="mt-8 flex items-center gap-2 text-xs text-slate-500"><Upload className="h-3.5 w-3.5" />Have an existing form? Use <strong>New document → Upload PDF / Word</strong> to add it to the library.</p>}
    </div>
  );
}
