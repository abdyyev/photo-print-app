import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  const params = new URL(request.url).searchParams;
  const values = params.getAll("variant");
  if (!values.length || values.length > 250 || values.some(value => !/^[1-9]\d{0,19}$/.test(value))) {
    throw new Response("Invalid product variants.", { status: 400 });
  }
  const masks = await db.printMask.findMany({
    where: { shop: session.shop, variantId: { in: values } },
    select: { variantId: true },
  });
  return Response.json({ variants: masks.map(mask => mask.variantId) }, {
    headers: { "Cache-Control": "no-store" },
  });
}
