import { allowPublic, tooMany } from "@/lib/guard";
import { getStore } from "@/lib/server/store";
import { vaultView } from "@/lib/server/qyber";
import { bad, fail, ok } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* GET /api/vault/<id>: one vault's owner, tree, balance, exit countdown and events. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await allowPublic(getStore(), request, "vault", 40, 1200))) return tooMany();
  const { id } = await ctx.params;
  if (!/^[1-9]\d{0,8}$/.test(id)) return bad("Vault ids are whole numbers from 1.");
  try {
    return ok(await vaultView(Number(id)), 10);
  } catch (e) {
    return fail(e);
  }
}
