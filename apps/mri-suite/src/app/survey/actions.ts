"use server";
import { headers } from "next/headers";
import { submitSurvey } from "@/server/services/survey";
import { formToObject } from "@/server/validation";
import { DomainError } from "@/server/errors";
import type { ActionResult } from "@/server/action";

/** Public (no sign-in) – anonymous patient satisfaction survey. */
export async function submitSurveyAction(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  try {
    const h = await headers();
    const ip = (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "").trim() || null;
    await submitSurvey(formToObject(fd), ip);
    return { ok: true, message: "Thank you – your response has been received.", data: { href: "/survey/thanks" } };
  } catch (e: any) {
    if (e instanceof DomainError) return { ok: false, error: e.message };
    console.error("[survey error]", e);
    return { ok: false, error: "Sorry, something went wrong. Please try again." };
  }
}
