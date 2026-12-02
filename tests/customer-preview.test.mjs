import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

test("preview lookup only returns ready, unexpired uploads owned by the same customer and shop", async () => {
  const uploads = [
    { id: "00000000-0000-4000-8000-000000000001", shop: "one.myshopify.com", customerId: "123", ready: true, expiresAt: new Date(Date.now() + 60_000), previewId: "preview", previewFormat: "jpg" },
    { id: "00000000-0000-4000-8000-000000000002", shop: "one.myshopify.com", customerId: null, ready: true, expiresAt: new Date(Date.now() + 60_000) },
    { id: "00000000-0000-4000-8000-000000000003", shop: "one.myshopify.com", customerId: "123", ready: false, expiresAt: new Date(Date.now() + 60_000) },
    { id: "00000000-0000-4000-8000-000000000004", shop: "one.myshopify.com", customerId: "123", ready: true, expiresAt: new Date(Date.now() - 1) },
  ];
  let queries = 0;
  globalThis.previewTestDb = { printUpload: { findFirst: async ({ where }) => {
    queries++;
    return uploads.find(upload => upload.id === where.id && upload.shop === where.shop &&
      upload.customerId === where.customerId && upload.ready === where.ready &&
      upload.expiresAt > where.expiresAt.gt) ?? null;
  } } };
  try {
    const result = await build({
      entryPoints: ["app/photo-print/customer-preview.server.ts"], bundle: true, write: false,
      platform: "node", format: "esm",
      plugins: [{ name: "test-db", setup(builder) {
        builder.onResolve({ filter: /db\.server$/ }, () => ({ path: "test-db", namespace: "test" }));
        builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({ contents: "export default globalThis.previewTestDb", loader: "js" }));
      } }],
    });
    const { customerPreview } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
    const ref = uploads[0].id;
    assert.equal((await customerPreview("one.myshopify.com", "123", ref)).previewId, "preview");
    assert.equal(await customerPreview("other.myshopify.com", "123", ref), null);
    assert.equal(await customerPreview("one.myshopify.com", "456", ref), null);
    assert.equal(await customerPreview("one.myshopify.com", "123", uploads[1].id), null);
    assert.equal(await customerPreview("one.myshopify.com", "123", uploads[2].id), null);
    assert.equal(await customerPreview("one.myshopify.com", "123", uploads[3].id), null);
    const before = queries;
    assert.equal(await customerPreview("one.myshopify.com", null, ref), null);
    assert.equal(await customerPreview("one.myshopify.com", "123", "not-a-reference"), null);
    assert.equal(queries, before);
  } finally {
    delete globalThis.previewTestDb;
  }
});
