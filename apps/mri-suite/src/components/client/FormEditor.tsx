"use client";
import { useState } from "react";
import { ActionForm, SubmitButton } from "./forms";
import { FormDocument } from "@/components/forms/FormDocument";
import { FORM_CATEGORIES, FORM_SYNTAX_HELP } from "@/lib/forms";
import type { ActionResult } from "@/server/action";

type Action = (p: ActionResult | null, fd: FormData) => Promise<ActionResult>;
export function FormEditor({ action, initial, hospital, department }: {
  action: Action; hospital: string; department: string;
  initial?: { id: string; title: string; category: string; description: string | null; version: string; body: string | null };
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [version, setVersion] = useState(initial?.version ?? "1.0");
  const [body, setBody] = useState(initial?.body ?? "# Patient details\n_ Full name | Age | Hospital number\n\n# Questions\n? Example question?\n\n= Patient signature | Date");
  return (
    <ActionForm action={action} className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {initial && <input type="hidden" name="id" value={initial.id} />}
      <div className="space-y-4">
        <div className="card space-y-4 p-5">
          <div><label className="label" htmlFor="f-title">Title *</label><input id="f-title" name="title" className="input" required maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label className="label" htmlFor="f-cat">Category</label><select id="f-cat" name="category" className="input" defaultValue={initial?.category ?? "PROCEDURE"}>{Object.entries(FORM_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
            <div><label className="label" htmlFor="f-ver">Version</label><input id="f-ver" name="version" className="input" maxLength={20} value={version} onChange={(e) => setVersion(e.target.value)} /></div>
          </div>
          <div><label className="label" htmlFor="f-desc">Short description</label><input id="f-desc" name="description" className="input" maxLength={300} defaultValue={initial?.description ?? ""} placeholder="When is this form used?" /></div>
        </div>
        <div className="card p-5">
          <label className="label" htmlFor="f-body">Form content *</label>
          <textarea id="f-body" name="body" className="input min-h-[420px] font-mono text-[13px] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} spellCheck={false} />
          <details className="mt-3 rounded-lg bg-slate-50 p-3 text-sm" open={!initial}>
            <summary className="cursor-pointer font-semibold text-slate-700">How to write a form</summary>
            <table className="mt-2 w-full text-xs"><tbody>{FORM_SYNTAX_HELP.map(([code, what]) => <tr key={code} className="border-t border-slate-200"><td className="py-1.5 pr-3 font-mono text-slate-800">{code}</td><td className="py-1.5 text-slate-600">{what}</td></tr>)}</tbody></table>
          </details>
        </div>
        <div className="flex gap-2"><SubmitButton>{initial ? "Save changes" : "Create document"}</SubmitButton></div>
      </div>
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Live preview</div>
        <div className="max-h-[calc(100vh-140px)] overflow-auto rounded-xl bg-slate-200/70 p-4 xl:sticky xl:top-4">
          <FormDocument title={title || "Untitled document"} version={version} body={body} hospital={hospital} department={department} />
        </div>
      </div>
    </ActionForm>
  );
}
