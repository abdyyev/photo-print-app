import sharp from "sharp";

export async function inspectMask(data: Buffer) {
  const image = sharp(data, { limitInputPixels: 16_000_000 });
  const metadata = await image.metadata();
  if (metadata.format !== "png" || !metadata.hasAlpha || !metadata.width || !metadata.height) {
    throw new Error("The mask must be a PNG with a transparent print area.");
  }
  const { data: pixels, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = info.width, height = info.height;
  let minX = width, minY = height, maxX = -1, maxY = -1, total = 0;
  let seedX = -1, seedY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] !== 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      if (seedX === -1) { seedX = x; seedY = y; }
      total++;
    }
  }
  const cropWidth = maxX - minX + 1;
  const cropHeight = maxY - minY + 1;
  if (total === 0 || cropWidth < 16 || cropHeight < 16) {
    throw new Error("The mask must contain one transparent print area of at least 16 × 16 pixels.");
  }
  const transparentAt = (x: number, y: number) => pixels[(y * width + x) * 4 + 3] === 0;
  const seen = new Uint8Array(width * height);
  const stack: [number, number][] = [[seedX, seedY]];
  seen[seedY * width + seedX] = 1;
  let filled = 0;
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    filled++;
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
      const index = ny * width + nx;
      if (!seen[index] && transparentAt(nx, ny)) {
        seen[index] = 1;
        stack.push([nx, ny]);
      }
    }
  }
  if (filled !== total) {
    throw new Error("The mask must contain one connected transparent print area.");
  }
  return { width, height, x: minX, y: minY, cropWidth, cropHeight };
}
