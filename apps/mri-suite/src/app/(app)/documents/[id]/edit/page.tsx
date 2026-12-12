import { notFound } from "next/navigation";
import { FolderOpen } from "lucide-react";
import { requireActor } from "@/server/auth";
import { getForm } from "@/server/services/forms";
import { getHospital } from "@/server/settings";
import { PageHeader, Notice } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client/forms";
import { FormEditor } from "@/components/client/FormEditor";
import { FORM_CATEGORIES } from "@/lib/forms";
import { saveFormAction } from "../../actions";
export const metadata = { title: "Edit MRI document" };

export default async function EditDocument({ params }: { params: Promise<{ id: string }> }) {
  await requireActor("forms.manage");
  const { id } = await params;
  const f = await getForm(id);
  if (!f) notFound();
  const h = await getHospital();
  const crumbs = [{ label: "MRI Documents & Forms", href: "/documents" }, { label: f.title, href: `/documents/${f.id}` }];
  if (f.file_stored_name) return (
    <div className="max-w-2xl">
      <PageHeader title="Edit document details" icon={FolderOpen} crumbs={crumbs} />
      <Notice tone="info" className="mb-4">This is an uploaded file ({f.file_original_name}). To change its content, upload a new version and archive this one.</Notice>
      <ActionForm action={saveFormAction} className="card space-y-4 p-5">
        <input type="hidden" name="id" value={f.id} />
        <div><label className="label">Title *</label><input name="title" className="input" required defaultValue={f.title} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label className="label">Category</label><select name="category" className="input" defaultValue={f.category}>{Object.entries(FORM_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
          <div><label className="label">Version</label><input name="version" className="input" defaultValue={f.version} /></div>
        </div>
        <div><label className="label">Short description</label><input name="description" className="input" defaultValue={f.description ?? ""} /></div>
        <SubmitButton>Save changes</SubmitButton>
      </ActionForm>
    </div>
  );
  return (
    <div>
      <PageHeader title={`Edit: ${f.title}`} icon={FolderOpen} crumbs={crumbs} description="Changes appear in the preview as you type. Consider raising the version number when the content changes." />
      <FormEditor action={saveFormAction} hospital={h?.name ?? "The Bank Hospital"} department={h?.department ?? "Radiology – MRI Unit"}
        initial={{ id: f.id, title: f.title, category: f.category, description: f.description, version: f.version, body: f.body }} />
    </div>
  );
}
