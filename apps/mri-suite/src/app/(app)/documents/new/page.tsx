import { FolderOpen } from "lucide-react";
import { requireActor } from "@/server/auth";
import { getHospital, getSettings } from "@/server/settings";
import { PageHeader, TabLinks } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/client/forms";
import { FormEditor } from "@/components/client/FormEditor";
import { FORM_CATEGORIES } from "@/lib/forms";
import { saveFormAction, uploadFormAction } from "../actions";
export const metadata = { title: "New MRI document" };

export default async function NewDocument({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requireActor("forms.manage");
  const sp = await searchParams;
  const upload = sp.mode === "upload";
  const [h, s] = await Promise.all([getHospital(), getSettings()]);
  return (
    <div>
      <PageHeader title="New MRI document" icon={FolderOpen} crumbs={[{ label: "MRI Documents & Forms", href: "/documents" }]} />
      <TabLinks active={upload ? "upload" : "create"} tabs={[{ key: "create", label: "Create a printable form", href: "/documents/new" }, { key: "upload", label: "Upload PDF / Word", href: "/documents/new?mode=upload" }]} />
      {upload ? (
        <ActionForm action={uploadFormAction} className="card mt-4 max-w-2xl space-y-4 p-5">
          <div><label className="label">Title *</label><input name="title" className="input" required maxLength={150} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label">Category</label><select name="category" className="input" defaultValue="PROCEDURE">{Object.entries(FORM_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            <div><label className="label">Version</label><input name="version" className="input" defaultValue="1.0" maxLength={20} /></div>
          </div>
          <div><label className="label">Short description</label><input name="description" className="input" maxLength={300} /></div>
          <div><label className="label">File * <span className="font-normal text-slate-500">(PDF or Word .docx, up to {s.uploadMaxMb} MB)</span></label>
            <input type="file" name="file" required accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="input" /></div>
          <SubmitButton pendingText="Uploading…">Upload document</SubmitButton>
        </ActionForm>
      ) : (
        <div className="mt-4"><FormEditor action={saveFormAction} hospital={h?.name ?? "The Bank Hospital"} department={h?.department ?? "Radiology – MRI Unit"} /></div>
      )}
    </div>
  );
}
