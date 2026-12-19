import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

const source = await readFile(new URL("../storefront/photo-print.js", import.meta.url), "utf8");
const inlineSource = await readFile(new URL("../storefront/photo-print-inline.js", import.meta.url), "utf8");
const gallerySource = await readFile(new URL("../storefront/photo-print-gallery.js", import.meta.url), "utf8");

async function waitFor(condition) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for storefront state");
}

function storefront({ custom = true, configured = ["11"], upload } = {}) {
  const opts = orient => `&opts=${encodeURIComponent(JSON.stringify([
    { n: "Size", v: "13x19" }, { n: "Material", v: "Luster" }, { n: "Orientation", v: orient },
  ]))}`;
  const block = custom ? `
    <div data-photo-print data-mode="inline" data-proxy-path="/apps/photo-print" data-selected-variant="11" hidden>
      <select data-variants>
        <option value="11" data-options='["13x19","Luster","Portrait"]' data-f="${opts("Portrait")}" data-available="true" data-price="$1">A</option>
        <option value="12" data-options='["13x19","Luster","Landscape"]' data-f="${opts("Landscape")}" data-available="true" data-price="$2">B</option>
      </select>
      <p data-price></p><div data-preview-container><canvas data-preview></canvas></div>
      <input data-photo type="file"><button data-remove></button>
      <input data-zoom type="range" min="0.1" max="4" value="1"><output data-zoom-value></output>
      <input data-rotation type="range" min="-180" max="180" value="0"><output data-rotation-value></output>
      <button data-reset></button><textarea data-w></textarea><p data-status></p>
    </div>` : "";
  const dom = new JSDOM(`<!doctype html><div class="shopify-section">
    <product-form-component><form action="/cart/add">
      <input name="id" value="11"><input name="quantity" value="2">
      <button type="submit">Add</button><div class="shopify-payment-button"></div>
    </form></product-form-component>
    ${block}</div>`, { url: "https://shop.example/products/print", runScripts: "outside-only" });
  const { window } = dom;
  const context = {
    clearRect() {}, fillRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    drawImage() {}, setLineDash() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    stroke() {}, arc() {}, fill() {}, strokeRect() {},
  };
  window.HTMLCanvasElement.prototype.getContext = () => context;
  window.HTMLCanvasElement.prototype.toBlob = callback => callback(new window.Blob(["preview"], { type: "image/jpeg" }));
  window.URL.createObjectURL = () => "blob:test";
  window.URL.revokeObjectURL = () => {};
  window.Image = class {
    naturalWidth = 100;
    naturalHeight = 100;
    set src(_url) { queueMicrotask(() => this.onload()); }
  };
  window.console.error = () => {};
  const requests = [];
  window.fetch = async (url, options) => {
    requests.push(String(url));
    if (String(url).includes("/config?")) {
      const variant = new URL(url, window.location.href).searchParams.get("variant");
      if (!configured.includes(variant)) return { ok: false, json: async () => ({ error: "No mask configured." }) };
      return { ok: true, json: async () => ({
        maskUrl: "/mask", width: 100, height: 100, x: 0, y: 0, cropWidth: 100, cropHeight: 100, updatedAt: "version",
      }) };
    }
    if (String(url).endsWith("/upload")) return upload ? upload(options.body) : {
      ok: true, json: async () => ({ reference: "photo-reference" }),
    };
    throw new Error(`Unexpected request: ${url}`);
  };
  const form = window.document.querySelector("form");
  const captured = [];
  const animations = [];
  window.document.addEventListener("click", event => {
    if (event.target.closest('button[type="submit"]')?.form === form) animations.push("animated");
  }, true);
  window.document.addEventListener("submit", event => {
    if (event.target !== form) return;
    event.preventDefault();
    captured.push(new window.FormData(form).get("properties[Print reference]"));
  }, true);
  window.eval(inlineSource.replace("export function initializeInline", "window.initializePhotoPrintInline = function"));
  window.loadPhotoPrintInline = async () => ({ initializeInline: window.initializePhotoPrintInline });
  window.eval(source.replace("import(root.dataset.inlineUrl)", "window.loadPhotoPrintInline()"));
  window.document.dispatchEvent(new window.Event("DOMContentLoaded"));
  const root = window.document.querySelector("[data-photo-print]");
  const payment = window.document.querySelector(".shopify-payment-button");
  return { dom, window, root, form, payment, captured, requests, animations };
}

function submit({ form }) {
  form.querySelector("button").click();
}

function choosePhoto({ window, root }) {
  const input = root.querySelector("[data-photo]");
  Object.defineProperty(input, "files", { configurable: true, value: [
    new window.File(["original"], "photo.png", { type: "image/png" }),
  ] });
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
}

test("native submission is blocked while the inline module loads", () => {
  const page = storefront();
  try {
    submit(page);
    assert.deepEqual(page.captured, []);
    assert.deepEqual(page.animations, []);
    assert.match(page.root.querySelector("[data-status]").textContent, /Checking photo customization/);
  } finally { page.dom.window.close(); }
});

test("non-custom products render no editor and keep native purchase", async () => {
  const page = storefront({ custom: false });
  try {
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(page.root, null);
    assert.deepEqual(page.requests, []);
    assert.equal(page.form.querySelector("button").hasAttribute("aria-disabled"), false);
    submit(page);
    assert.deepEqual(page.captured, [null]);
    assert.deepEqual(page.animations, ["animated"]);
  } finally { page.dom.window.close(); }
});

test("custom product uses the native form with a photo reference", async () => {
  const page = storefront();
  try {
    await waitFor(() => !page.root.hidden && page.requests.some(url => url.includes("/config?")));
    assert.match(page.requests.find(url => url.includes("/config?")), /opts=/);
    await waitFor(() => !page.root.querySelector("[data-photo]").disabled);
    assert.equal(page.payment.hidden, true);
    const button = page.form.querySelector("button");
    await waitFor(() => button.getAttribute("aria-disabled") === "true");
    assert.equal(button.classList.contains("pp-inline-unavailable"), true);
    submit(page);
    assert.deepEqual(page.captured, []);
    assert.deepEqual(page.animations, []);
    assert.match(page.root.querySelector("[data-status]").textContent, /Choose a photo/);
    page.form.requestSubmit();
    assert.deepEqual(page.captured, []);
    choosePhoto(page);
    await waitFor(() => !page.root.querySelector("[data-zoom]").disabled);
    await waitFor(() => !button.hasAttribute("aria-disabled"));
    submit(page);
    await waitFor(() => page.captured.length === 1);
    assert.deepEqual(page.captured, ["photo-reference"]);
    assert.deepEqual(page.animations, ["animated"]);
    assert.equal(page.form.querySelector('[name="properties[Print reference]"]').value, "photo-reference");
    page.root.querySelector("[data-remove]").click();
    await waitFor(() => button.getAttribute("aria-disabled") === "true");
    submit(page);
    assert.deepEqual(page.captured, ["photo-reference"]);
    assert.deepEqual(page.animations, ["animated"]);
    assert.match(page.root.querySelector("[data-status]").textContent, /Choose a photo/);
  } finally { page.dom.window.close(); }
});

test("special wishes are attached as a line item property", async () => {
  const page = storefront();
  try {
    await waitFor(() => !page.root.hidden && page.requests.some(url => url.includes("/config?")));
    choosePhoto(page);
    await waitFor(() => !page.root.querySelector("[data-zoom]").disabled);
    page.root.querySelector("[data-w]").value = "Print without borders";
    submit(page);
    await waitFor(() => page.captured.length === 1);
    assert.equal(page.form.querySelector('[name="properties[Special wishes]"]').value, "Print without borders");
  } finally { page.dom.window.close(); }
});

test("theme button replacement and native disabled state are preserved", async () => {
  const page = storefront();
  try {
    await waitFor(() => !page.root.hidden && page.requests.some(url => url.includes("/config?")));
    const oldButton = page.form.querySelector("button");
    const button = page.window.document.createElement("button");
    button.type = "submit";
    button.disabled = true;
    oldButton.replaceWith(button);
    await waitFor(() => button.getAttribute("aria-disabled") === "true");
    choosePhoto(page);
    await waitFor(() => !page.root.querySelector("[data-zoom]").disabled);
    await waitFor(() => !button.hasAttribute("aria-disabled"));
    assert.equal(button.disabled, true);
    assert.equal(button.classList.contains("pp-inline-unavailable"), false);
  } finally { page.dom.window.close(); }
});

test("theme reactions to button attributes do not cause repeated mutations", async () => {
  const page = storefront();
  try {
    await waitFor(() => !page.root.hidden && page.requests.some(url => url.includes("/config?")));
    choosePhoto(page);
    await waitFor(() => !page.root.querySelector("[data-zoom]").disabled);
    const button = page.form.querySelector("button");
    await waitFor(() => !button.hasAttribute("aria-disabled"));
    let changes = 0;
    const observer = new page.window.MutationObserver(() => {
      changes++;
      page.form.appendChild(page.window.document.createElement("span"));
      if (changes > 5) observer.disconnect();
    });
    observer.observe(button, { attributes: true, attributeFilter: ["aria-disabled"] });
    page.root.querySelector("[data-remove]").click();
    await waitFor(() => changes > 0);
    await new Promise(resolve => setTimeout(resolve, 25));
    observer.disconnect();
    assert.equal(changes, 1);
    assert.equal(button.getAttribute("aria-disabled"), "true");
  } finally { page.dom.window.close(); }
});

test("variant changes during upload prevent adding a wrong reference", async () => {
  let resolveUpload;
  const page = storefront({ configured: ["11", "12"], upload: () => new Promise(resolve => { resolveUpload = resolve; }) });
  try {
    await waitFor(() => !page.root.hidden && page.requests.some(url => url.includes("/config?")));
    choosePhoto(page);
    await waitFor(() => !page.root.querySelector("[data-zoom]").disabled);
    submit(page);
    await waitFor(() => !!resolveUpload);
    page.form.querySelector('[name="id"]').value = "12";
    const event = new page.window.Event("shopify:product:select", { bubbles: true });
    event.promise = Promise.resolve({ variant: { id: "gid://shopify/ProductVariant/12" } });
    page.form.dispatchEvent(event);
    resolveUpload({ ok: true, json: async () => ({ reference: "old-reference" }) });
    await waitFor(() => page.requests.some(url => url.includes("variant=12")));
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(page.captured, []);
  } finally { page.dom.window.close(); }
});

test("a missing mask on one variant blocks that personalized item", async () => {
  const page = storefront();
  try {
    await waitFor(() => !page.root.hidden && page.requests.some(url => url.includes("/config?")));
    choosePhoto(page);
    await waitFor(() => !page.root.querySelector("[data-zoom]").disabled);
    page.form.querySelector('[name="id"]').value = "12";
    const event = new page.window.Event("shopify:product:select", { bubbles: true });
    event.promise = Promise.resolve({ variant: { id: "gid://shopify/ProductVariant/12" } });
    page.form.dispatchEvent(event);
    await waitFor(() => /No mask/.test(page.root.querySelector("[data-status]").textContent));
    await waitFor(() => page.form.querySelector("button").getAttribute("aria-disabled") === "true");
    submit(page);
    assert.deepEqual(page.captured, []);
    assert.deepEqual(page.animations, []);
  } finally { page.dom.window.close(); }
});

test("gallery preview still switches views and restores the theme on unload", () => {
  const dom = new JSDOM(`<!doctype html><div class="shopify-section"><media-gallery></media-gallery>
    <div data-photo-print><div data-preview-container></div></div></div>`, { runScripts: "outside-only" });
  try {
    const { window } = dom;
    window.eval(gallerySource.replace("export function initializeGallery", "window.initializeGallery = function"));
    const section = window.document.querySelector(".shopify-section");
    const gallery = section.querySelector("media-gallery");
    const root = section.querySelector("[data-photo-print]");
    const preview = root.querySelector("[data-preview-container]");
    let draws = 0;
    const show = window.initializeGallery(root, section, preview, () => draws++);
    assert.equal(preview.classList.contains("pp-gallery-hidden"), true);
    show();
    assert.equal(gallery.classList.contains("pp-gallery-hidden"), true);
    assert.equal(draws, 1);
    section.dispatchEvent(new window.Event("shopify:section:unload", { bubbles: true }));
    assert.equal(root.contains(preview), true);
    assert.equal(gallery.classList.contains("pp-gallery-hidden"), false);
  } finally { dom.window.close(); }
});
