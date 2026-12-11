import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

async function loadMask(url) {
  const result = await build({
    entryPoints: ["app/routes/proxy.mask.ts"], bundle: true, write: false, platform: "node", format: "esm",
    plugins: [{ name: "test-mocks", setup(builder) {
      builder.onResolve({ filter: /shopify\.server$|db\.server$/ }, () => ({ path: "mock", namespace: "mock" }));
      builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
        contents: "export const authenticate = { public: { appProxy: (...a) => globalThis.maskRouteTest.authenticate.public.appProxy(...a) } }; export default { get formatMask() { return globalThis.maskRouteTest.db.formatMask; }, get printMask() { return globalThis.maskRouteTest.db.printMask; } };",
        loader: "js",
      }));
    } }],
  });
  const { loader } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
  return loader({ request: new Request(`https://example.test/proxy/mask${url}`) });
}

test("mask route serves a format mask by exact key (preserving uppercase orientation)", async () => {
  const lookedUp = [];
  globalThis.maskRouteTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: {
      formatMask: { findUnique: async ({ where }) => {
        lookedUp.push(where.shop_key.key);
        return where.shop_key.key === "luster-6x13-L" ? { image: png } : null;
      } },
      printMask: { findUnique: async () => null },
    },
  };
  try {
    const response = await loadMask("?key=luster-6x13-L");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/png");
    assert.deepEqual(lookedUp, ["luster-6x13-L"]);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
  } finally { delete globalThis.maskRouteTest; }
});

test("mask route still serves a per-variant override by variant id", async () => {
  let variantLookup = null;
  globalThis.maskRouteTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: {
      formatMask: { findUnique: async () => { throw new Error("should not be queried"); } },
      printMask: { findUnique: async ({ where }) => {
        variantLookup = where.shop_variantId.variantId;
        return { image: png };
      } },
    },
  };
  try {
    const response = await loadMask("?variant=123");
    assert.equal(response.status, 200);
    assert.equal(variantLookup, "123");
  } finally { delete globalThis.maskRouteTest; }
});

test("mask route rejects a malformed key", async () => {
  globalThis.maskRouteTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: { formatMask: { findUnique: async () => null }, printMask: { findUnique: async () => null } },
  };
  try {
    await assert.rejects(loadMask("?key=..%2F..%2Fetc"), error => error instanceof Response && error.status === 400);
  } finally { delete globalThis.maskRouteTest; }
});
