import type { PrismaClient } from "@prisma/client";
import { buildFormatKey, formatCandidates } from "./format.server";

export type MaskBounds = {
  width: number;
  height: number;
  x: number;
  y: number;
  cropWidth: number;
  cropHeight: number;
  updatedAt: Date;
};

const select = { width: true, height: true, x: true, y: true, cropWidth: true, cropHeight: true, updatedAt: true } as const;

export async function resolveMask(
  db: PrismaClient,
  shop: string,
  variantId: string,
  parts: { size?: string | null; material?: string | null; orientation?: string | null; style?: string | null },
): Promise<{ mask: MaskBounds | null; key: string | null }> {
  const override = await db.printMask.findUnique({
    where: { shop_variantId: { shop, variantId } },
    select,
  });
  if (override) return { mask: override, key: null };

  const formatKey = buildFormatKey(parts);
  if (formatKey) {
    for (const key of formatCandidates(formatKey)) {
      const shared = await db.formatMask.findUnique({
        where: { shop_key: { shop, key } },
        select,
      });
      if (shared) return { mask: shared, key };
    }
  }
  return { mask: null, key: null };
}
