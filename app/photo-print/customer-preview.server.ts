import db from "../db.server";

const referencePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function customerPreview(shop: string, customerId: string | null, reference: string | null) {
  if (!customerId || !reference || !referencePattern.test(reference)) return null;
  return db.printUpload.findFirst({
    where: { id: reference, shop, customerId, ready: true, expiresAt: { gt: new Date() } },
    select: { previewId: true, previewFormat: true, expiresAt: true },
  });
}
