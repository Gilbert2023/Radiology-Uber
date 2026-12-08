import "server-only";
import { NextResponse } from "next/server";
import { getActor, type SessionActor } from "./auth";
import { DomainError } from "./errors";

/** JSON API wrapper: requires a session and maps domain errors to HTTP status codes. */
export function withActor<C>(fn: (actor: SessionActor, req: Request, ctx: C) => Promise<Response | unknown>) {
  return async (req: Request, ctx: C) => {
    try {
      const actor = await getActor();
      if (!actor) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
      if (actor.mustChangePassword) return NextResponse.json({ error: "Password change required" }, { status: 401 });
      const out = await fn(actor, req, ctx);
      return out instanceof Response ? out : NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      if (e instanceof DomainError) {
        const status = e.code === "FORBIDDEN" ? 403 : e.code === "NOT_FOUND" ? 404 : e.code === "CONFLICT" ? 409 : 400;
        return NextResponse.json({ error: e.message }, { status });
      }
      console.error(e);
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  };
}
