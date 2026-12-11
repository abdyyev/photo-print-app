import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { numericVariant } from "../photo-print/request.server";
import { buildFormatKey } from "../photo-print/format.server";

type MaskBounds = { width: number; height: number; x: number; y: number; cropWidth: number; cropHeight: number; updatedAt: Date };

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  const url = new URL(request.url);
  const variantId = numericVariant(url.searchParams.get("variant"));
  const prefix = url.searchParams.get("path_prefix");
  if (!prefix || !/^\/(?:apps|a|tools|community)\/[a-zA-Z0-9_-]+$/.test(prefix)) {
    throw new Response("Invalid app proxy path.", { status: 400 });
  }
  const select = { width: true, height: true, x: true, y: true, cropWidth: true, cropHeight: true, updatedAt: true } as const;

  const override = await db.printMask.findUnique({
    where: { shop_variantId: { shop: session.shop, variantId } },
    select,
  });

  let mask: MaskBounds | null = override;
  let maskKey: string | null = null;
  if (!mask) {
    const formatKey = buildFormatKey({
      material: url.searchParams.get("material"),
      size: url.searchParams.get("size"),
      orientation: url.searchParams.get("orientation"),
    });
    if (formatKey) {
      const candidates = orientationCodeFromKey(formatKey)
        ? [formatKey, formatKeyWithoutOrientation(formatKey)]
        : [formatKey];
      for (const key of candidates) {
        const shared = await db.formatMask.findUnique({
          where: { shop_key: { shop: session.shop, key } },
          select,
        });
        if (shared) { mask = shared; maskKey = key; break; }
      }
    }
  }

  if (!mask) return Response.json({ error: "No print mask is configured for this variant." }, { status: 404 });
  const maskQuery = maskKey
    ? `key=${encodeURIComponent(maskKey)}`
    : `variant=${encodeURIComponent(variantId)}`;
  return Response.json({
    ...mask,
    maskUrl: `${prefix}/mask?${maskQuery}&v=${encodeURIComponent(mask.updatedAt.toISOString())}`,
  }, { headers: { "Cache-Control": "no-store" } });
}

function orientationCodeFromKey(key: string): string {
  const last = key.split("-").pop() || "";
  return last === "L" || last === "P" ? last : "";
}

function formatKeyWithoutOrientation(key: string): string {
  return key.replace(/-(L|P)$/i, "");
}
