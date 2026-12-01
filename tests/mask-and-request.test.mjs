import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { inspectMask } from "../app/photo-print/mask.server.ts";
import { numericVariant, readForm } from "../app/photo-print/request.server.ts";

async function maskWithOpening(extraPixel = false) {
  const width = 64, height = 80;
  const pixels = Buffer.alloc(width * height * 4, 255);
  for (let y = 11; y < 51; y++) {
    for (let x = 7; x < 37; x++) pixels[(y * width + x) * 4 + 3] = 0;
  }
  if (extraPixel) pixels[3] = 0;
  return sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

test("detects the exact transparent mask rectangle", async () => {
  assert.deepEqual(await inspectMask(await maskWithOpening()), {
    width: 64, height: 80, x: 7, y: 11, cropWidth: 30, cropHeight: 40,
  });
});

test("rejects masks with multiple transparent regions", async () => {
  await assert.rejects(inspectMask(await maskWithOpening(true)), /one fully transparent rectangular opening/);
});

test("multipart parsing preserves original bytes and enforces a size limit", async () => {
  const bytes = Uint8Array.from([0, 1, 13, 10, 128, 255]);
  const form = new FormData();
  form.set("original", new File([bytes], "original.png", { type: "image/png" }));
  const request = new Request("https://example.test", { method: "POST", body: form });
  const parsed = await readForm(request, 1024);
  assert.deepEqual(new Uint8Array(await parsed.get("original").arrayBuffer()), bytes);
  const tooLarge = new Request("https://example.test", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=test" },
    body: new Uint8Array(11),
  });
  await assert.rejects(readForm(tooLarge, 10), error => error instanceof Response && error.status === 413);
});

test("rejects invalid variant IDs", () => {
  assert.equal(numericVariant("12345"), "12345");
  assert.throws(() => numericVariant("123 OR 1=1"), error => error instanceof Response && error.status === 400);
});
