import { allowPublic, tooMany } from "@/lib/guard";
import { getStore } from "@/lib/server/store";
import { chainFacts } from "@/lib/server/qyber";
import { fail, ok } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

/* GET /api/chain: head block, gas price and ETH/USD (Chainlink) for the live strip. Cached 8 s, CDN 10 s. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "chain", 60, 1200))) return tooMany();
  try {
    return ok(await chainFacts("x"), 10);
  } catch (e) {
    return fail(e);
  }
}
