import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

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
    return {
      isConnected: true, dataset: { key },
      querySelector: selector => selector === ".cart-items__media-image" ? image : null,
      image,
    };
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

test("copy notices follow personalized items in cart page and drawer, even without a preview", async () => {
  const reference = "00000000-0000-4000-8000-000000000001";
  const dom = new JSDOM(`<!doctype html><div data-photo-print-cart-preview data-proxy-path="/apps/photo-print"></div>
    <table><tbody>
      <tr class="cart-items__table-row" data-key="photo"><td class="cart-items__quantity"></td></tr>
      <tr class="cart-items__table-row" data-key="ordinary"><td class="cart-items__quantity"></td></tr>
    </tbody></table>
    <table><tbody>
      <tr class="cart-items__table-row" data-key="photo"><td class="cart-items__quantity">
        <img class="cart-items__media-image" src="/product.jpg">
      </td></tr>
    </tbody></table>`, { url: "https://shop.example/cart", runScripts: "outside-only" });
  try {
    const { window } = dom;
    window.fetch = async () => ({ ok: true, json: async () => ({ items: [
      { key: "photo", properties: { "Print reference": reference } },
      { key: "ordinary", properties: {} },
    ] }) });
    window.Image = class {
      set src(_value) { queueMicrotask(() => this.onerror()); }
    };
    window.console.warn = () => {};
    const source = await readFile(new URL("../extensions/photo-print/assets/cart-preview.js", import.meta.url), "utf8");
    window.eval(source);
    await new Promise(resolve => setTimeout(resolve, 150));
    const photoRows = window.document.querySelectorAll('[data-key="photo"]');
    const notices = window.document.querySelectorAll("[data-photo-print-copy-notice]");
    assert.equal(notices.length, 2);
    assert.equal(notices[0].textContent, "Each copy uses the same photo and placement.");
    assert.equal(window.document.querySelector('[data-key="ordinary"] [data-photo-print-copy-notice]'), null);
    assert.equal(photoRows[1].querySelector("img").getAttribute("src"), "/product.jpg");
    notices[0].remove();
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(window.document.querySelectorAll("[data-photo-print-copy-notice]").length, 2);
    const replacement = photoRows[1].cloneNode(true);
    replacement.querySelector("[data-photo-print-copy-notice]").remove();
    photoRows[1].replaceWith(replacement);
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(window.document.querySelectorAll("[data-photo-print-copy-notice]").length, 2);
  } finally { dom.window.close(); }
});
