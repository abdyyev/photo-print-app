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

export function normalizeSegment(value: string | null | undefined): string {
  const normalized = normalizeMaterial(value);
  if (!normalized || normalized === "standard" || normalized === "none") return "";
  return normalized;
}

export function buildFormatKey(parts: {
  size?: string | null;
  material?: string | null;
  orientation?: string | null;
  extra?: (string | null | undefined)[];
}): string | null {
  const material = normalizeMaterial(parts.material);
  const size = normalizeSize(parts.size);
  const orientation = orientationCode(parts.orientation);
  const extra = (parts.extra || []).map(normalizeSegment).filter(Boolean);
  const segments = [material, size, ...extra, orientation].filter(Boolean);
  return segments.length ? segments.join("-") : null;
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
  const parts: { size?: string; material?: string; orientation?: string; extra: string[] } = { extra: [] };
  for (const option of options) {
    const name = (option.name || "").toLowerCase();
    if (name === "size") parts.size = option.value;
    else if (name === "material" || name === "paper") parts.material = option.value;
    else if (name === "orientation") parts.orientation = option.value;
    else parts.extra.push(option.value);
  }
  return buildFormatKey(parts);
}

export function parseMaskFilename(name: string, defaultMaterial = ""): string | null {
  if (!/-mask\.png$/i.test(name)) return null;
  const base = name.replace(/\.png$/i, "").replace(/-mask$/i, "");
  const sizeMatch = base.match(/(\d{1,3}x\d{1,3})/i);
  if (!sizeMatch || sizeMatch.index === undefined) return null;
  const size = sizeMatch[1].toLowerCase();
  const before = base.slice(0, sizeMatch.index).replace(/-+$/g, "");
  const after = base.slice(sizeMatch.index + sizeMatch[1].length);
  const material = normalizeMaterial(before || defaultMaterial);
  let orientation = "";
  let style = "";
  const withOrientation = after.match(/^-?(.+)-([LP])$/i);
  if (withOrientation) {
    style = normalizeMaterial(withOrientation[1]);
    orientation = withOrientation[2].toUpperCase();
  } else {
    const onlyOrientation = after.match(/^-?([LP])$/i);
    if (onlyOrientation) orientation = onlyOrientation[1].toUpperCase();
    else style = normalizeMaterial(after.replace(/^-+/, ""));
  }
  const segments = [material, size, style, orientation].filter(Boolean);
  return segments.length ? segments.join("-") : null;
}
