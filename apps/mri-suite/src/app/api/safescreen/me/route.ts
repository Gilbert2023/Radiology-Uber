import { withActor } from "@/server/apiHandler";
import { deviceKey, profile } from "@/server/services/safescreen";
import { ForbiddenError } from "@/server/errors";

/** Who is using SafeScreen, what they may do, and the key for their offline (not-yet-uploaded) forms. */
export const GET = withActor(async (actor) => {
  const p = profile(actor);
  if (!p.canCapture && !p.canView) throw new ForbiddenError("Your role does not have access to SafeScreen.");
  return { ...p, key: p.canCapture ? await deviceKey(actor) : null };
});
