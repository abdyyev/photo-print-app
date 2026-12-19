import type { PrismaClient } from "@prisma/client";

const DEFAULT_DIMENSIONS = ["Border style"];

export async function loadFormatDimensions(db: PrismaClient, shop: string): Promise<string[]> {
  const setting = await db.shopSetting.findUnique({ where: { shop } });
  const value = setting?.formatDimensions;
  if (Array.isArray(value)) {
    const cleaned = value
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map(item => item.trim());
    if (cleaned.length > 0) return cleaned;
  }
  return DEFAULT_DIMENSIONS;
}
