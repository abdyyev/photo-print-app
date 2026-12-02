import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { customerPreview } from "../photo-print/customer-preview.server";
import { proxyCustomerId } from "../photo-print/customer-identity";
import { privateDownloadUrl } from "../photo-print/cloudinary.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  const upload = await customerPreview(session.shop, proxyCustomerId(request), new URL(request.url).searchParams.get("reference"));
  if (!upload || !upload.previewFormat) throw new Response("Preview unavailable.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const response = await fetch(privateDownloadUrl(upload.previewId, upload.previewFormat));
  if (!response.ok || !response.body) {
    console.error("Could not retrieve cart preview:", response.status);
    throw new Response("Preview unavailable.", { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(response.body, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
