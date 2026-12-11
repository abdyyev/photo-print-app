const SIZE_PATTERN = /^\d{1,3}x\d{1,3}$/i;

export function normalizeSize(value: string | null | undefined): string {
  const size = (value || "")
    .toLowerCase()
    .replace(/["″”]/g, "")
    .replace(/×/g, "x")
    .replace(/\s+/g, "");
  return SIZE_PATTERN.test(size) ? size : "";
}

export function normalizeMaterial(value: string | null | undefined): string {
  return (value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function orientationCode(value: string | null | undefined): string {
  const normalized = (value || "").trim().toLowerCase();
  if (normalized === "portrait" || normalized === "p" || normalized === "vertical" || normalized === "v") return "P";
  if (normalized === "landscape" || normalized === "l" || normalized === "horizontal" || normalized === "h") return "L";
  return "";
}

export function buildFormatKey(parts: {
  size?: string | null;
  material?: string | null;
  orientation?: string | null;
}): string | null {
  const material = normalizeMaterial(parts.material);
  const size = normalizeSize(parts.size);
  if (!material || !size) return null;
  const orientation = orientationCode(parts.orientation);
  return [material, size, orientation].filter(Boolean).join("-");
}

export function orientationCodeFromKey(key: string): string {
  const last = key.split("-").pop() || "";
  return last === "L" || last === "P" ? last : "";
}

export function formatKeyWithoutOrientation(key: string): string {
  return key.replace(/-(L|P)$/i, "");
}

export function formatCandidates(key: string): string[] {
  return orientationCodeFromKey(key) ? [key, formatKeyWithoutOrientation(key)] : [key];
}

export function formatKeyFromOptions(options: { name: string; value: string }[]): string | null {
  const parts: { size?: string; material?: string; orientation?: string } = {};
  for (const option of options) {
    const name = (option.name || "").toLowerCase();
    if (name === "size") parts.size = option.value;
    else if (name === "material" || name === "paper") parts.material = option.value;
    else if (name === "orientation") parts.orientation = option.value;
  }
  return buildFormatKey(parts);
}

const MASK_FILE_PATTERN = /^([a-z0-9][a-z0-9-]*?-)?(\d{1,3}x\d{1,3})(?:-([LP]))?$/i;

export function parseMaskFilename(name: string, defaultMaterial = ""): string | null {
  const base = name.replace(/\.png$/i, "").replace(/-mask$/i, "");
  const match = base.match(MASK_FILE_PATTERN);
  if (!match) return null;
  let material = match[1] ? match[1].replace(/-$/, "") : defaultMaterial;
  material = normalizeMaterial(material);
  const size = match[2].toLowerCase();
  if (!material || !size) return null;
  const orientation = (match[3] || "").toUpperCase();
  return [material, size, orientation].filter(Boolean).join("-");
}
