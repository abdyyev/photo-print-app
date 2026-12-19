import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { numericVariant } from "../photo-print/request.server";
import { resolveMask } from "../photo-print/resolve-mask.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  const url = new URL(request.url);
  const variantId = numericVariant(url.searchParams.get("variant"));
  const prefix = url.searchParams.get("path_prefix");
  if (!prefix || !/^\/(?:apps|a|tools|community)\/[a-zA-Z0-9_-]+$/.test(prefix)) {
    throw new Response("Invalid app proxy path.", { status: 400 });
  }
  const { mask, key } = await resolveMask(db, session.shop, variantId, {
    material: url.searchParams.get("material"),
    size: url.searchParams.get("size"),
    orientation: url.searchParams.get("orientation"),
    style: url.searchParams.get("style"),
  });
  if (!mask) return Response.json({ error: "No print mask is configured for this variant." }, { status: 404 });
  const maskQuery = key
    ? `key=${encodeURIComponent(key)}`
    : `variant=${encodeURIComponent(variantId)}`;
  return Response.json({
    ...mask,
    maskUrl: `${prefix}/mask?${maskQuery}&v=${encodeURIComponent(mask.updatedAt.toISOString())}`,
  }, { headers: { "Cache-Control": "no-store" } });
}
