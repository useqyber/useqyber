import { allowPublic, tooMany } from "@/lib/guard";
import { getStore } from "@/lib/server/store";
import { treeView } from "@/lib/server/qyber";
import { bad, fail, ok } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/* GET /api/tree/<id>: one tree's owner, key, 1,024-index bitmap, every recorded use and every refused reuse. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await allowPublic(getStore(), request, "tree", 40, 1200))) return tooMany();
  const { id } = await ctx.params;
  if (!/^[1-9]\d{0,8}$/.test(id)) return bad("Tree ids are whole numbers from 1.");
  try {
    return ok(await treeView(Number(id)), 10);
  } catch (e) {
    return fail(e);
  }
}
