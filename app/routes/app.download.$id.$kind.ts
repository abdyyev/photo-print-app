import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { privateDownloadUrl } from "../photo-print/cloudinary.server";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  if (!params.id || !/^[0-9a-f-]{36}$/.test(params.id) ||
      (params.kind !== "original" && params.kind !== "preview")) {
    throw new Response("Not found.", { status: 404 });
  }
  const upload = await db.printUpload.findFirst({
    where: { id: params.id, shop: session.shop, ready: true, expiresAt: { gt: new Date() } },
  });
  if (!upload) throw new Response("Photo not found or expired.", { status: 404 });
  const id = params.kind === "original" ? upload.originalId : upload.previewId;
  const format = params.kind === "original" ? upload.originalFormat : upload.previewFormat;
  if (!format || !/^[a-z0-9]+$/.test(format)) throw new Response("Photo format is unavailable.", { status: 500 });
  const response = await fetch(privateDownloadUrl(id, format));
  if (!response.ok || !response.body) {
    console.error(`Cloudinary download failed for print reference ${upload.id}: ${response.status}`);
    throw new Response("Could not retrieve the photo.", { status: 502 });
  }
  const type = format === "jpg" || format === "jpeg" ? "image/jpeg" :
    format === "png" ? "image/png" : format === "webp" ? "image/webp" : "application/octet-stream";
  return new Response(response.body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${params.kind === "original" ? "attachment" : "inline"}; filename="${params.kind}-${upload.id}.${format}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
