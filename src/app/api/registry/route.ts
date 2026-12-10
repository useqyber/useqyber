import { allowPublic, tooMany } from "@/lib/guard";
import { getStore } from "@/lib/server/store";
import { overview } from "@/lib/server/qyber";
import { fail, ok } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* GET /api/registry: the registry's and the vault's own counters plus their newest events (whole-history log scan). */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "registry", 40, 1200))) return tooMany();
  try {
    return ok(await overview("x"), 10);
  } catch (e) {
    return fail(e);
  }
}
