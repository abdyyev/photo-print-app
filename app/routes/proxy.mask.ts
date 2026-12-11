import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  const url = new URL(request.url);
  const key = url.searchParams.get("key");
  let image: Buffer | null = null;
  if (key !== null) {
    if (!/^[a-z0-9][a-z0-9-]{0,200}$/i.test(key)) throw new Response("Invalid mask key.", { status: 400 });
    const mask = await db.formatMask.findUnique({
      where: { shop_key: { shop: session.shop, key: key.toLowerCase() } },
      select: { image: true },
    });
    if (mask) image = Buffer.from(mask.image);
  } else {
    const variantId = url.searchParams.get("variant");
    if (!variantId || !/^[1-9]\d{0,19}$/.test(variantId)) throw new Response("Invalid product variant.", { status: 400 });
    const mask = await db.printMask.findUnique({
      where: { shop_variantId: { shop: session.shop, variantId } },
      select: { image: true },
    });
    if (mask) image = Buffer.from(mask.image);
  }
  if (!image) throw new Response("Mask not found.", { status: 404 });
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
