import sharp from "sharp";

export async function inspectMask(data: Buffer) {
  const image = sharp(data, { limitInputPixels: 16_000_000 });
  const metadata = await image.metadata();
  if (metadata.format !== "png" || !metadata.hasAlpha || !metadata.width || !metadata.height) {
    throw new Error("The mask must be a PNG with a transparent rectangular print area.");
  }
  const { data: pixels, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width, minY = info.height, maxX = -1, maxY = -1, count = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (pixels[(y * info.width + x) * 4 + 3] !== 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      count++;
    }
  }
  const cropWidth = maxX - minX + 1;
  const cropHeight = maxY - minY + 1;
  if (cropWidth < 16 || cropHeight < 16 || count !== cropWidth * cropHeight) {
    throw new Error("The mask must contain one fully transparent rectangular opening of at least 16 × 16 pixels.");
  }
  return { width: info.width, height: info.height, x: minX, y: minY, cropWidth, cropHeight };
}
