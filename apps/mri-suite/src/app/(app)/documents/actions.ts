"use server";
import { runAction, type ActionResult } from "@/server/action";
import { formToObject } from "@/server/validation";
import { saveForm, setFormActive, uploadForm } from "@/server/services/forms";
type A = (p: ActionResult | null, fd: FormData) => Promise<ActionResult>;

export const saveFormAction: A = async (_, fd) => runAction(async (actor) => {
  const id = String(fd.get("id") ?? "") || null;
  const r = await saveForm(actor, id, formToObject(fd));
  return { message: id ? "Document saved." : "Document created.", data: { href: `/documents/${r.id}` } };
}, "/documents");
export const uploadFormAction: A = async (_, fd) => runAction(async (actor) => {
  const f = fd.get("file");
  const r = await uploadForm(actor, formToObject(fd), f instanceof File ? f : null);
  return { message: "Document uploaded.", data: { href: `/documents/${r.id}` } };
}, "/documents");
export const archiveFormAction: A = async (_, fd) => runAction(async (actor) => {
  const restore = fd.get("op") === "restore";
  await setFormActive(actor, String(fd.get("id")), restore);
  return restore ? "Document restored." : { message: "Document archived.", data: { href: "/documents" } };
}, "/documents");
