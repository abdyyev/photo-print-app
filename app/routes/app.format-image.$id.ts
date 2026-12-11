import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const id = params.id;
  if (!id || !/^[a-z0-9]+$/i.test(id)) throw new Response("Not found.", { status: 404 });
  const mask = await db.formatMask.findFirst({
    where: { id, shop: session.shop },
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
