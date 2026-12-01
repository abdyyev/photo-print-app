import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { numericVariant } from "../photo-print/request.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  const url = new URL(request.url);
  const variantId = numericVariant(url.searchParams.get("variant"));
  const mask = await db.printMask.findUnique({
    where: { shop_variantId: { shop: session.shop, variantId } },
    select: { width: true, height: true, x: true, y: true, cropWidth: true, cropHeight: true, updatedAt: true },
  });
  if (!mask) return Response.json({ error: "No print mask is configured for this variant." }, { status: 404 });
  const prefix = url.searchParams.get("path_prefix");
  if (!prefix || !/^\/(?:apps|a|tools|community)\/[a-zA-Z0-9_-]+$/.test(prefix)) {
    throw new Response("Invalid app proxy path.", { status: 400 });
  }
  return Response.json({
    ...mask,
    maskUrl: `${prefix}/mask?variant=${encodeURIComponent(variantId)}&v=${encodeURIComponent(mask.updatedAt.toISOString())}`,
  }, { headers: { "Cache-Control": "no-store" } });
}
