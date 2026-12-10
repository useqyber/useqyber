import { allowPublic, tooMany } from "@/lib/guard";
import { getStore } from "@/lib/server/store";
import { latestSignature } from "@/lib/server/qyber";
import { fail, ok } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* GET /api/signature/latest: the newest recorded LMS signature with its tree key, so a browser can check it again. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "sig", 30, 900))) return tooMany();
  try {
    return ok(await latestSignature("x"), 15);
  } catch (e) {
    return fail(e);
  }
}
