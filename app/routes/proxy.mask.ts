import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { numericVariant } from "../photo-print/request.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  const variantId = numericVariant(new URL(request.url).searchParams.get("variant"));
  const mask = await db.printMask.findUnique({
    where: { shop_variantId: { shop: session.shop, variantId } },
    select: { image: true },
  });
  if (!mask) throw new Response("Mask not found.", { status: 404 });
  return new Response(new Uint8Array(mask.image), {
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
