import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("cart previews replace only authorized images and handle rerendered rows", async () => {
  const good = "00000000-0000-4000-8000-000000000001";
  const denied = "00000000-0000-4000-8000-000000000002";
  const row = key => {
    const attributes = { src: "/product.jpg", srcset: "/product-small.jpg 1x" };
    const image = {
      isConnected: true, alt: "Product",
      getAttribute: name => attributes[name] ?? null,
      setAttribute: (name, value) => { attributes[name] = value; },
      removeAttribute: name => { delete attributes[name]; },
      addEventListener: () => {},
      get src() { return attributes.src; },
      set src(value) { attributes.src = value; },
      attributes,
    };
    return { isConnected: true, dataset: { key }, querySelector: () => image, image };
  };
  const rows = [row("authorized"), row("denied")];
  const items = [
    { key: "authorized", properties: { "Print reference": good } },
    { key: "denied", properties: { "Print reference": denied } },
  ];
  let mutation;
  const source = await readFile(new URL("../extensions/photo-print/assets/cart-preview.js", import.meta.url), "utf8");
  runInNewContext(source, {
    document: {
      documentElement: {},
      querySelector: () => ({ dataset: { proxyPath: "/apps/photo-print" } }),
      querySelectorAll: () => rows,
    },
    window: { Shopify: { routes: { root: "/" } } },
    fetch: async () => ({ ok: true, json: async () => ({ items }) }),
    Image: class {
      set src(value) {
        this.value = value;
        setTimeout(() => value.includes(denied) ? this.onerror() : this.onload(), 0);
      }
      get src() { return this.value; }
    },
    MutationObserver: class {
      constructor(callback) { mutation = callback; }
      observe() {}
    },
    setTimeout, clearTimeout, console: { warn() {}, error: console.error },
  });
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.match(rows[0].image.src, new RegExp(good));
  assert.equal(rows[0].image.attributes.srcset, undefined);
  assert.equal(rows[1].image.src, "/product.jpg");
  rows[0] = row("authorized");
  mutation();
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.match(rows[0].image.src, new RegExp(good));
});
