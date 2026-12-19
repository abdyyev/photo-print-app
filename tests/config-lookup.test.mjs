import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const bounds = { width: 100, height: 100, x: 1, y: 2, cropWidth: 80, cropHeight: 60, updatedAt: new Date("2026-01-01T00:00:00Z") };

const opts = encodeURIComponent(JSON.stringify([
  { n: "Size", v: '13" x 19"' },
  { n: "Material", v: "Luster" },
  { n: "Orientation", v: "Portrait" },
]));

async function loadConfig() {
  const result = await build({
    entryPoints: ["app/routes/proxy.config.ts"], bundle: true, write: false, platform: "node", format: "esm",
    plugins: [{ name: "test-mocks", setup(builder) {
      builder.onResolve({ filter: /shopify\.server$|db\.server$/ }, () => ({ path: "mock", namespace: "mock" }));
      builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
        contents: "export const authenticate = { public: { appProxy: (...a) => globalThis.configTest.authenticate.public.appProxy(...a) } }; export default { get printMask() { return globalThis.configTest.db.printMask; }, get formatMask() { return globalThis.configTest.db.formatMask; }, get shopSetting() { return globalThis.configTest.db.shopSetting; } };",
        loader: "js",
      }));
    } }],
  });
  const { loader } = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
  const response = await loader({ request: new Request(`https://example.test/proxy/config?variant=11&path_prefix=%2Fapps%2Fphoto-print&opts=${opts}`) });
  return { status: response.status, body: await response.json() };
}

test("config resolves variant override before shared format mask", async () => {
  globalThis.configTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: {
      shopSetting: { findUnique: async () => null },
      printMask: { findUnique: async () => ({ ...bounds }) },
      formatMask: { findUnique: async () => { throw new Error("format mask should not be queried when override exists"); } },
    },
  };
  try {
    const { status, body } = await loadConfig();
    assert.equal(status, 200);
    assert.equal(body.cropWidth, 80);
    assert.match(body.maskUrl, /\/apps\/photo-print\/mask\?variant=11/);
  } finally { delete globalThis.configTest; }
});

test("config falls back to shared format mask keyed by material-size-orientation", async () => {
  const keys = [];
  globalThis.configTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: {
      shopSetting: { findUnique: async () => null },
      printMask: { findUnique: async () => null },
      formatMask: { findUnique: async ({ where }) => { keys.push(where.shop_key.key); return { ...bounds }; } },
    },
  };
  try {
    const { status, body } = await loadConfig();
    assert.equal(status, 200);
    assert.deepEqual(keys, ["luster-13x19-P"]);
    assert.equal(body.cropWidth, 80);
    assert.match(body.maskUrl, /key=luster-13x19-P/);
  } finally { delete globalThis.configTest; }
});

test("config falls back to orientation-less key when no orientation mask exists", async () => {
  const keys = [];
  globalThis.configTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: {
      shopSetting: { findUnique: async () => null },
      printMask: { findUnique: async () => null },
      formatMask: { findUnique: async ({ where }) => {
        keys.push(where.shop_key.key);
        return where.shop_key.key === "luster-13x19" ? { ...bounds } : null;
      } },
    },
  };
  try {
    const { status, body } = await loadConfig();
    assert.equal(status, 200);
    assert.deepEqual(keys, ["luster-13x19-P", "luster-13x19"]);
    assert.equal(body.cropWidth, 80);
  } finally { delete globalThis.configTest; }
});

test("config returns 404 when no mask resolves", async () => {
  globalThis.configTest = {
    authenticate: { public: { appProxy: async () => ({ session: { shop: "one.myshopify.com" } }) } },
    db: {
      shopSetting: { findUnique: async () => null },
      printMask: { findUnique: async () => null },
      formatMask: { findUnique: async () => null },
    },
  };
  try {
    const { status, body } = await loadConfig();
    assert.equal(status, 404);
    assert.equal(body.error, "No print mask is configured for this variant.");
  } finally { delete globalThis.configTest; }
});
