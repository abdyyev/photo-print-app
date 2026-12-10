import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { numericVariant } from "../photo-print/request.server";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const variantId = numericVariant(params.variantId ?? "");
  const mask = await db.printMask.findUnique({
    where: { shop_variantId: { shop: session.shop, variantId } },
    select: { image: true },
  });
  if (!mask) throw new Response("Mask not found.", { status: 404 });
  return new Response(new Uint8Array(mask.image), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
