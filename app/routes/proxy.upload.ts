import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import type { Metadata } from "sharp";
import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { deletePrivate, uploadPrivate } from "../photo-print/cloudinary.server";
import { numericVariant, readForm, optionsFromJson } from "../photo-print/request.server";
import { proxyCustomerId } from "../photo-print/customer-identity";
import { resolveMask } from "../photo-print/resolve-mask.server";
import { loadFormatDimensions } from "../photo-print/shop-settings.server";
import { formatKeyFromOptions } from "../photo-print/format.server";

const DAY = 24 * 60 * 60 * 1000;
let uploadsInFlight = 0;

function placementFrom(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.length > 2000) throw new Response("Invalid placement.", { status: 400 });
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { throw new Response("Invalid placement.", { status: 400 }); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Response("Invalid placement.", { status: 400 });
  }
  const input = parsed as Record<string, unknown>;
  const number = (key: string, min: number, max: number) => {
    const value = input[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      throw new Response("Invalid placement.", { status: 400 });
    }
    return value;
  };
  return {
    offsetX: number("offsetX", -100_000, 100_000),
    offsetY: number("offsetY", -100_000, 100_000),
    zoom: number("zoom", 0.1, 4),
    rotation: number("rotation", -180, 180),
    naturalWidth: number("naturalWidth", 1, 50_000),
    naturalHeight: number("naturalHeight", 1, 50_000),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) throw new Response("App is not installed.", { status: 401 });
  if (uploadsInFlight >= 1) {
    return Response.json({ error: "Another photo is being processed. Please try again shortly." }, {
      status: 503, headers: { "Retry-After": "5" },
    });
  }
  uploadsInFlight++;
  try {
    return await handleUpload(request, session.shop, proxyCustomerId(request));
  } finally {
    uploadsInFlight--;
  }
}

async function handleUpload(request: Request, shop: string, customerId: string | null) {
  const form = await readForm(request, 54 * 1024 * 1024);
  const variantId = numericVariant(form.get("variant"));
  const maskVersion = form.get("maskVersion");
  const format = new URLSearchParams(String(form.get("format") || ""));
  const options = optionsFromJson(format.get("opts"));
  const dimensions = await loadFormatDimensions(db, shop);
  const formatKey = options ? formatKeyFromOptions(options, dimensions) : null;
  const { mask } = await resolveMask(db, shop, variantId, formatKey);
  if (!mask || typeof maskVersion !== "string" || maskVersion !== mask.updatedAt.toISOString()) {
    return Response.json({ error: "The print mask changed. Please refresh the page and arrange your photo again." }, { status: 409 });
  }
  const original = form.get("original");
  const preview = form.get("preview");
  if (!(original instanceof File) || !(preview instanceof File) ||
      original.size < 1 || original.size > 50 * 1024 * 1024 ||
      preview.size < 1 || preview.size > 3 * 1024 * 1024) {
    return Response.json({ error: "Choose an image up to 50 MB." }, { status: 400 });
  }
  const placement = placementFrom(form.get("placement"));
  const originalBytes = Buffer.from(await original.arrayBuffer());
  const previewBytes = Buffer.from(await preview.arrayBuffer());
  let originalInfo: Metadata, previewInfo: Metadata;
  try {
    [originalInfo, previewInfo] = await Promise.all([
      sharp(originalBytes, { limitInputPixels: 100_000_000 }).metadata(),
      sharp(previewBytes, { limitInputPixels: 16_000_000 }).metadata(),
    ]);
  } catch {
    return Response.json({ error: "Could not read the image. Please use a JPEG, PNG, or WebP." }, { status: 400 });
  }
  const thumbnailScale = Math.min(1, 800 / Math.max(mask.width, mask.height));
  if (!["jpeg", "png", "webp"].includes(originalInfo.format || "") ||
      previewInfo.format !== "jpeg" ||
      previewInfo.width !== Math.round(mask.width * thumbnailScale) ||
      previewInfo.height !== Math.round(mask.height * thumbnailScale)) {
    return Response.json({ error: "The photo or preview is not a supported image." }, { status: 400 });
  }
  const id = randomUUID();
  const originalId = `photo-prints/${id}/original`;
  const previewId = `photo-prints/${id}/preview`;
  const admitted = await db.$transaction(async tx => {
    const now = new Date();
    await tx.uploadQuota.upsert({
      where: { shop },
      create: { shop, touchedAt: now },
      update: { touchedAt: now },
    });
    const minute = await tx.uploadAttempt.count({ where: { shop, createdAt: { gte: new Date(now.getTime() - 60_000) } } });
    const day = await tx.uploadAttempt.count({ where: { shop, createdAt: { gte: new Date(now.getTime() - DAY) } } });
    if (minute >= 20 || day >= 500) return false;
    await tx.uploadAttempt.create({ data: { shop } });
    await tx.printUpload.create({
      data: {
        id, shop, customerId, variantId, originalId, previewId,
        placement: { ...placement, mask: { ...mask, updatedAt: mask.updatedAt.toISOString() } },
        expiresAt: new Date(now.getTime() + 30 * DAY),
      },
    });
    return true;
  }, { timeout: 10_000 });
  if (!admitted) return Response.json({ error: "The store has reached its upload limit. Please try again later." }, { status: 429 });
  try {
    const originalResult = await uploadPrivate(originalId, originalBytes);
    if (originalResult.etag !== createHash("md5").update(originalBytes).digest("hex")) {
      throw new Error("Cloudinary did not confirm the original photo checksum.");
    }
    const previewResult = await uploadPrivate(previewId, previewBytes);
    if (!originalResult.format || !previewResult.format) throw new Error("Cloudinary did not return image formats.");
    await db.printUpload.update({
      where: { id },
      data: { ready: true, originalFormat: originalResult.format, previewFormat: previewResult.format },
    });
    return Response.json({ reference: id });
  } catch (error) {
    console.error("Photo upload failed:", error);
    await db.printUpload.update({ where: { id }, data: { expiresAt: new Date() } });
    const results = await Promise.allSettled([deletePrivate(originalId), deletePrivate(previewId)]);
    if (results.every(result => result.status === "fulfilled")) await db.printUpload.deleteMany({ where: { id } });
    else console.error("Failed upload cleanup will be retried by the scheduled job.");
    return Response.json({ error: "Photo upload failed. Please try again." }, { status: 502 });
  }
}
