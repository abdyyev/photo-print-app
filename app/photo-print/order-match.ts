export type OrderLine = {
  id: string;
  title: string;
  quantity: number;
  variant: { id: string } | null;
  customAttributes: { key: string; value: string }[];
};

export type UploadForMatch = {
  id: string;
  variantId: string;
  customerId: string | null;
  ready: boolean;
  createdAt: Date;
  expiresAt: Date;
};

export type MatchStatus = "missing" | "invalid" | "unavailable" | "mismatch" | "unverified" | "matched";

export function referenceFor(line: OrderLine): { reference: string | null; invalid: boolean } {
  const refs = line.customAttributes.filter(attribute => attribute.key === "Print reference");
  if (refs.length === 0) return { reference: null, invalid: false };
  if (refs.length !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(refs[0].value)) {
    return { reference: null, invalid: true };
  }
  return { reference: refs[0].value, invalid: false };
}

export function matchOrderLine(
  line: OrderLine,
  upload: UploadForMatch | null,
  orderCustomerId: string | null,
  orderCreatedAt: Date,
  now: Date,
): MatchStatus {
  const { reference, invalid } = referenceFor(line);
  if (invalid) return "invalid";
  if (!reference) return "missing";
  if (!upload || upload.id !== reference || !upload.ready || upload.expiresAt <= now) return "unavailable";
  const variant = /^gid:\/\/shopify\/ProductVariant\/([1-9]\d*)$/.exec(line.variant?.id ?? "")?.[1] ?? null;
  const customer = /^gid:\/\/shopify\/Customer\/([1-9]\d*)$/.exec(orderCustomerId ?? "")?.[1] ?? null;
  if ((variant && variant !== upload.variantId) ||
      (customer && upload.customerId && customer !== upload.customerId)) return "mismatch";
  if (!variant || !customer || !upload.customerId || upload.createdAt > orderCreatedAt) return "unverified";
  return "matched";
}
