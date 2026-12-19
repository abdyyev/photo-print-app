import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSize, normalizeMaterial, orientationCode, normalizeSegment, buildFormatKey, parseMaskFilename, formatKeyFromOptions, formatCandidates } from "../app/photo-print/format.server.ts";

test("format key building normalizes option values", () => {
  assert.equal(normalizeSize('13" x 19"'), "13x19");
  assert.equal(normalizeSize("13 x 19"), "13x19");
  assert.equal(normalizeSize("24×36"), "24x36");
  assert.equal(normalizeSize("not a size"), "");
  assert.equal(normalizeMaterial("Vinyl Sticker"), "vinyl-sticker");
  assert.equal(normalizeMaterial("Luster"), "luster");
  assert.equal(normalizeMaterial("  Satin  "), "satin");
  assert.equal(orientationCode("Portrait"), "P");
  assert.equal(orientationCode("Landscape"), "L");
  assert.equal(orientationCode("Horizontal"), "L");
  assert.equal(orientationCode("Vertical"), "P");
  assert.equal(orientationCode(""), "");
  assert.equal(normalizeSegment("Standard"), "");
  assert.equal(normalizeSegment("Borders"), "borders");
  assert.equal(normalizeSegment("Dashed grid"), "dashed-grid");
  assert.equal(buildFormatKey({ material: "Luster", size: '13" x 19"', orientation: "Portrait" }), "luster-13x19-P");
  assert.equal(buildFormatKey({ material: "Luster", size: '13" x 13"' }), "luster-13x13");
  assert.equal(buildFormatKey({ material: "Luster", size: '13" x 19"', orientation: "Landscape", extra: ["Borders"] }), "luster-13x19-borders-L");
  assert.equal(buildFormatKey({ material: "Luster", size: '13" x 19"', orientation: "Landscape", extra: ["Dashed grid"] }), "luster-13x19-dashed-grid-L");
  assert.equal(buildFormatKey({ material: "Luster", size: '13" x 19"', orientation: "Landscape", extra: ["Standard"] }), "luster-13x19-L");
  assert.equal(buildFormatKey({ material: "Luster", size: '13" x 19"', orientation: "Landscape", extra: ["Borders", "Yes"] }), "luster-13x19-borders-yes-L");
  assert.equal(buildFormatKey({ size: '6" x 13"' }), "6x13");
  assert.equal(buildFormatKey({ size: '6" x 13"', orientation: "Landscape" }), "6x13-L");
  assert.equal(buildFormatKey({ material: "Luster", size: '6" x 13"' }), "luster-6x13");
  assert.equal(buildFormatKey({ material: "", size: "13x19" }), "13x19");
  assert.equal(buildFormatKey({}), null);
});

test("mask filenames parse into format keys", () => {
  assert.equal(parseMaskFilename("satin-10x13-L-mask.png"), "satin-10x13-L");
  assert.equal(parseMaskFilename("vinyl-sticker-10x13-P-mask.png"), "vinyl-sticker-10x13-P");
  assert.equal(parseMaskFilename("luster-13x19-P-mask.png"), "luster-13x19-P");
  assert.equal(parseMaskFilename("13x13-mask.png", "luster"), "luster-13x13");
  assert.equal(parseMaskFilename("10x17-mask.png", "satin"), "satin-10x17");
  assert.equal(parseMaskFilename("luster-13x19-borders-L-mask.png"), "luster-13x19-borders-L");
  assert.equal(parseMaskFilename("luster-13x19-dashed-grid-L-mask.png"), "luster-13x19-dashed-grid-L");
  assert.equal(parseMaskFilename("6x13-mask.png"), "6x13");
  assert.equal(parseMaskFilename("6x13-L-mask.png"), "6x13-L");
  assert.equal(parseMaskFilename("10x17.png"), null);
  assert.equal(parseMaskFilename("10x17-P.png"), null);
  assert.equal(parseMaskFilename("garbage.png"), null);
});

test("format keys derive from variant options and produce candidates", () => {
  assert.equal(formatKeyFromOptions([
    { name: "Size", value: '13" x 19"' },
    { name: "Material", value: "Luster" },
    { name: "Orientation", value: "Horizontal" },
  ]), "luster-13x19-L");
  assert.equal(formatKeyFromOptions([
    { name: "Size", value: "10x17" },
    { name: "Material", value: "Satin" },
  ]), "satin-10x17");
  assert.equal(formatKeyFromOptions([
    { name: "Size", value: '13" x 19"' },
    { name: "Material", value: "Luster 260gsm" },
    { name: "Orientation", value: "Landscape" },
    { name: "Border style", value: "Dashed grid" },
  ]), "luster-260gsm-13x19-dashed-grid-L");
  assert.equal(formatKeyFromOptions([
    { name: "Size", value: '13" x 19"' },
    { name: "Material", value: "Luster 260gsm" },
    { name: "Orientation", value: "Landscape" },
    { name: "Border style", value: "Standard" },
  ]), "luster-260gsm-13x19-L");
  assert.equal(formatKeyFromOptions([
    { name: "Size", value: '13" x 19"' },
    { name: "Material", value: "Luster 260gsm" },
    { name: "Orientation", value: "Landscape" },
    { name: "Border style", value: "border-5mm" },
    { name: "Watermark", value: "Yes" },
    { name: "Mask shape", value: "Rounded" },
  ]), "luster-260gsm-13x19-border-5mm-yes-rounded-L");
  assert.equal(formatKeyFromOptions([]), null);
  assert.equal(formatKeyFromOptions([
    { name: "Size", value: '6" x 13"' },
  ]), "6x13");
  assert.deepEqual(formatCandidates("luster-13x19-P"), ["luster-13x19-P", "luster-13x19"]);
  assert.deepEqual(formatCandidates("satin-10x17"), ["satin-10x17"]);
  assert.deepEqual(formatCandidates("luster-13x19-borders-L"), ["luster-13x19-borders-L", "luster-13x19-borders"]);
});
