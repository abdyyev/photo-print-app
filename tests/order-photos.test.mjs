import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { matchOrderLine } from "../app/photo-print/order-match.ts";

const reference = "00000000-0000-4000-8000-000000000001";
const line = {
  id: "gid://shopify/LineItem/9", title: "Print", quantity: 1,
  variant: { id: "gid://shopify/ProductVariant/12" },
  customAttributes: [{ key: "Print reference", value: reference }],
};
const upload = {
  id: reference, customerId: "123", variantId: "12", ready: true,
  createdAt: new Date("2026-01-01"), expiresAt: new Date("2026-02-01"),
};
const customer = "gid://shopify/Customer/123";
const orderDate = new Date("2026-01-02");
const now = new Date("2026-01-03");

test("order matching flags missing, ambiguous, expired, mismatched and unverified uploads", () => {
  const check = (item = line, photo = upload, owner = customer, date = orderDate) =>
    matchOrderLine(item, photo, owner, date, now);
  assert.equal(check(), "matched");
  assert.equal(check({ ...line, customAttributes: [] }), "missing");
  assert.equal(check({ ...line, customAttributes: [...line.customAttributes, ...line.customAttributes] }), "invalid");
  assert.equal(check(line, null), "unavailable");
  assert.equal(check(line, { ...upload, expiresAt: now }), "unavailable");
  assert.equal(check(line, { ...upload, ready: false }), "unavailable");
  assert.equal(check(line, { ...upload, customerId: "456" }), "mismatch");
  assert.equal(check(line, { ...upload, variantId: "999" }), "mismatch");
  assert.equal(check(line, { ...upload, customerId: null }), "unverified");
  assert.equal(check(line, upload, null), "unverified");
  assert.equal(check({ ...line, variant: null }), "unverified");
  assert.equal(check(line, upload, customer, new Date("2025-01-01")), "unverified");
});

async function bundle(entry, mocks) {
  const result = await build({
    entryPoints: [entry], bundle: true, write: false, platform: "node", format: "cjs",
    packages: "external",
    plugins: [{ name: "test-mocks", setup(builder) {
      for (const [pattern, globalName] of mocks) {
        builder.onResolve({ filter: pattern }, () => ({ path: globalName, namespace: "mock" }));
      }
      builder.onLoad({ filter: /.*/, namespace: "mock" }, args => ({
        contents: `export default globalThis.${args.path}.db;
          export const authenticate = globalThis.${args.path}.authenticate;
          export const orderPhotos = globalThis.${args.path}.orderPhotos;
          export const orderIdFrom = globalThis.${args.path}.orderIdFrom;
          export const orderZip = globalThis.${args.path}.orderZip;
          export const privateDownloadUrl = globalThis.${args.path}.privateDownloadUrl;`,
        loader: "js",
      }));
    } }],
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(
    createRequire(import.meta.url), module, module.exports,
  );
  return module.exports;
}

test("order lookup paginates Shopify items and restricts uploads to the authenticated shop", async () => {
  const queriedShops = [];
  globalThis.orderDbTest = { db: { printUpload: { findMany: async ({ where }) => {
    queriedShops.push(where.shop);
    return where.shop === "one.myshopify.com" ? [{ ...upload, expiresAt: new Date(Date.now() + 60_000) }] : [];
  } } } };
  try {
    const { orderPhotos, orderIdFrom } = await bundle("app/photo-print/order-photos.server.ts", [[/db\.server$/, "orderDbTest"]]);
    assert.equal(orderIdFrom("123"), "gid://shopify/Order/123");
    assert.throws(() => orderIdFrom("123/extra"), error => error instanceof Response && error.status === 400);
    let calls = 0;
    const admin = { graphql: async (_query, { variables }) => {
      calls++;
      const first = variables.after === null;
      return Response.json({ data: { order: {
        id: "gid://shopify/Order/123", name: "#1", createdAt: orderDate.toISOString(), customer: { id: customer },
        lineItems: {
          nodes: first ? [{ ...line, customAttributes: [] }] : [line],
          pageInfo: { hasNextPage: first, endCursor: first ? "next" : null },
        },
      } } });
    } };
    const first = await orderPhotos(admin, "one.myshopify.com", orderIdFrom("123"));
    assert.deepEqual(first.lines.map(item => item.status), ["missing", "matched"]);
    assert.equal(calls, 2);
    const other = await orderPhotos(admin, "other.myshopify.com", orderIdFrom("123"));
    assert.equal(other.lines[1].status, "unavailable");
    assert.deepEqual(queriedShops, ["one.myshopify.com", "other.myshopify.com"]);
  } finally {
    delete globalThis.orderDbTest;
  }
});

test("ZIP endpoint rechecks staff order and blocks mismatches or unconfirmed guests", async () => {
  let status = "mismatch", zipped = 0, authenticated = 0;
  globalThis.orderTest = {
    authenticate: { admin: async () => { authenticated++; return { admin: {}, session: { shop: "store.myshopify.com" } }; } },
    orderIdFrom: id => id,
    orderPhotos: async (_admin, shop, id) => {
      assert.equal(shop, "store.myshopify.com");
      assert.equal(id, "gid://shopify/Order/1");
      return { lines: [{ line, reference, upload, status }] };
    },
    orderZip: async () => { zipped++; return new Response("zip"); },
  };
  try {
    const { action } = await bundle("app/routes/app.order-zip.ts", [
      [/shopify\.server$/, "orderTest"], [/order-photos\.server$/, "orderTest"], [/order-zip\.server$/, "orderTest"],
    ]);
    function request(confirm = false) {
      const body = new FormData();
      body.set("order", "gid://shopify/Order/1");
      body.set("line", line.id);
      if (confirm) body.set("confirm", "yes");
      return new Request("https://example.test/app/order-zip", { method: "POST", body });
    }
    await assert.rejects(action({ request: request(true) }), error => error instanceof Response && error.status === 403);
    status = "unverified";
    await assert.rejects(action({ request: request() }), error => error instanceof Response && error.status === 403);
    assert.equal(zipped, 0);
    assert.equal(await (await action({ request: request(true) })).text(), "zip");
    assert.equal(zipped, 1);
    assert.equal(authenticated, 3);
  } finally {
    delete globalThis.orderTest;
  }
});

test("ZIP contains unchanged original and placement, and fails if an asset is missing", async () => {
  const originalFetch = globalThis.fetch;
  const original = Buffer.from([0, 1, 128, 255, 13, 10]);
  const preview = Buffer.from("placement");
  globalThis.zipTest = { privateDownloadUrl: id => `https://example.test/${id}` };
  globalThis.fetch = async url => new Response(url.endsWith("/original") ? original : preview);
  const dir = await mkdtemp(join(tmpdir(), "photo-print-zip-test-"));
  try {
    const { orderZip } = await bundle("app/photo-print/order-zip.server.ts", [[/cloudinary\.server$/, "zipTest"]]);
    const asset = { originalId: "original", originalFormat: "png", previewId: "preview", previewFormat: "jpg" };
    const result = await orderZip(asset, reference);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    const path = join(dir, "photos.zip");
    await writeFile(path, Buffer.from(await result.arrayBuffer()));
    execFileSync("unzip", ["-t", path]);
    execFileSync("unzip", ["-q", path, "-d", dir]);
    assert.deepEqual(await readFile(join(dir, `original-${reference}.png`)), original);
    assert.deepEqual(await readFile(join(dir, `placement-${reference}.jpg`)), preview);
    globalThis.fetch = async url => url.endsWith("/preview") ? new Response(null, { status: 404 }) : new Response(original);
    await assert.rejects(orderZip(asset, reference), error => error instanceof Response && error.status === 502);
    globalThis.fetch = async url => {
      if (url.endsWith("/preview")) throw new Error("network error");
      return new Response(original);
    };
    await assert.rejects(orderZip(asset, reference), error => error instanceof Response && error.status === 502);
  } finally {
    globalThis.fetch = originalFetch;
    delete globalThis.zipTest;
    await rm(dir, { recursive: true, force: true });
  }
});
