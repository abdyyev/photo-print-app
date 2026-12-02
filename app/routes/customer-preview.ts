import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { customerPreview } from "../photo-print/customer-preview.server";
import { accountCustomerId } from "../photo-print/customer-identity";
import { privateDownloadUrl } from "../photo-print/cloudinary.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { cors, sessionToken } = await authenticate.public.customerAccount(request);
  const headers = { "Cache-Control": "private, no-store" };
  const shop = sessionToken.dest;
  const customerId = accountCustomerId(sessionToken.sub);
  if (sessionToken.aud !== process.env.SHOPIFY_API_KEY || typeof shop !== "string" ||
      !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) || !customerId) {
    return cors(Response.json({ error: "Preview unavailable." }, { status: 401, headers }));
  }
  const upload = await customerPreview(shop, customerId, new URL(request.url).searchParams.get("reference"));
  if (!upload || !upload.previewFormat || upload.expiresAt.getTime() <= Date.now() + 60_000) {
    return cors(Response.json({ error: "Preview unavailable." }, { status: 404, headers }));
  }
  return cors(Response.json({ url: privateDownloadUrl(upload.previewId, upload.previewFormat) }, { headers }));
}

export async function action({ request }: LoaderFunctionArgs) {
  await authenticate.public.customerAccount(request);
  throw new Response("Method not allowed.", { status: 405 });
}
