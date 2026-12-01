import { timingSafeEqual } from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { deletePrivate } from "../photo-print/cloudinary.server";

export async function action({ request }: ActionFunctionArgs) {
  const secret = process.env.CLEANUP_SECRET;
  if (!secret) throw new Response("Cleanup is not configured.", { status: 503 });
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(request.headers.get("authorization") || "");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    throw new Response("Unauthorized.", { status: 401 });
  }
  await db.uploadAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
  const expired = await db.printUpload.findMany({
    where: { expiresAt: { lte: new Date() } },
    select: { id: true, originalId: true, previewId: true },
    orderBy: { expiresAt: "asc" },
    take: 100,
  });
  let deleted = 0, failed = 0;
  for (const upload of expired) {
    const results = await Promise.allSettled([deletePrivate(upload.originalId), deletePrivate(upload.previewId)]);
    if (results.some(result => result.status === "rejected")) {
      failed++;
      console.error(`Cleanup failed for print reference ${upload.id}.`);
      continue;
    }
    await db.printUpload.deleteMany({ where: { id: upload.id } });
    deleted++;
  }
  return Response.json({ deleted, failed, more: expired.length === 100 }, { status: failed ? 500 : 200 });
}
