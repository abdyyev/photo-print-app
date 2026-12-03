import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

test("variant mask lookup is shop-scoped and rejects invalid or excessive input", async () => {
  let queries = 0;
  globalThis.variantMaskTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: { printMask: { findMany: async ({ where }) => {
      queries++;
      assert.equal(where.shop, "one.myshopify.com");
      assert.deepEqual(where.variantId.in, ["1", "2"]);
      return [{ variantId: "1" }];
    } } },
  };
  try {
    const result = await build({
      entryPoints: ["app/routes/proxy.variants.ts"], bundle: true, write: false, platform: "node", format: "esm",
      plugins: [{ name: "test-mocks", setup(builder) {
        builder.onResolve({ filter: /shopify\.server$|db\.server$/ }, () => ({ path: "mock", namespace: "mock" }));
        builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
          contents: "export const authenticate = globalThis.variantMaskTest.authenticate; export default globalThis.variantMaskTest.db",
          loader: "js",
        }));
      } }],
    });
    const { loader } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
    const request = query => new Request(`https://example.test/proxy/variants?${query}`);
    const response = await loader({ request: request("variant=1&variant=2") });
    assert.deepEqual(await response.json(), { variants: ["1"] });
    assert.equal(response.headers.get("cache-control"), "no-store");
    await assert.rejects(loader({ request: request("variant=1&variant=invalid") }), error => error instanceof Response && error.status === 400);
    await assert.rejects(loader({ request: request(Array(251).fill("variant=1").join("&")) }), error => error instanceof Response && error.status === 400);
    assert.equal(queries, 1);
  } finally {
    delete globalThis.variantMaskTest;
  }
});
