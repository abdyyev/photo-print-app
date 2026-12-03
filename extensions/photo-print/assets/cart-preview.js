(() => {
  const embed = document.querySelector("[data-photo-print-cart-preview]");
  if (!embed) return;
  const path = embed.dataset.proxyPath;
  let timer;
  let version = 0;
  const attempted = new WeakSet();
  const processed = new WeakMap();

  async function update() {
    const rows = [...document.querySelectorAll("tr.cart-items__table-row[data-key]")];
    if (!rows.some(row => {
      const previous = processed.get(row);
      if (!previous || previous.key !== row.dataset.key) return true;
      if (!previous.personalized) return false;
      const container = row.querySelector(".cart-items__quantity") || row.querySelector(".cart-items__details");
      if (container && !row.querySelector("[data-photo-print-copy-notice]")) return true;
      const image = row.querySelector(".cart-items__media-image");
      return image && !attempted.has(image);
    })) return;
    const current = ++version;
    try {
      const root = window.Shopify?.routes?.root || "/";
      const response = await fetch(`${root}cart.js`, { headers: { Accept: "application/json" }, cache: "no-store" });
      if (!response.ok) throw new Error(`Cart request failed: ${response.status}`);
      const cart = await response.json();
      if (current !== version) return;
      for (const row of rows) {
        if (!row.isConnected) continue;
        const item = cart.items.find(item => item.key === row.dataset.key);
        if (!item) continue;
        const reference = item?.properties?.["Print reference"];
        const personalized = typeof reference === "string" && /^[0-9a-f-]{36}$/i.test(reference);
        processed.set(row, { key: item.key, personalized });
        if (!personalized) continue;
        const container = row.querySelector(".cart-items__quantity") || row.querySelector(".cart-items__details");
        if (container && !row.querySelector("[data-photo-print-copy-notice]")) {
          const notice = document.createElement("p");
          notice.dataset.photoPrintCopyNotice = "";
          notice.textContent = "Each copy uses the same photo and placement.";
          container.appendChild(notice);
        }
        const image = row.querySelector(".cart-items__media-image");
        if (!image || attempted.has(image)) continue;
        attempted.add(image);
        const preview = new Image();
        preview.onload = () => {
          if (!image.isConnected || row.dataset.key !== item.key) return;
          const original = image.getAttribute("src");
          const originalSrcset = image.getAttribute("srcset");
          const originalAlt = image.alt;
          image.addEventListener("error", () => {
            if (originalSrcset !== null) image.setAttribute("srcset", originalSrcset);
            if (original !== null) image.src = original;
            image.alt = originalAlt;
            console.warn("Print preview unavailable; showing the product image.");
          }, { once: true });
          image.removeAttribute("srcset");
          image.src = preview.src;
          image.alt = "Your print preview";
        };
        preview.onerror = () => console.warn("Print preview unavailable; showing the product image.");
        preview.src = `${path}/preview?reference=${encodeURIComponent(reference)}`;
      }
    } catch (error) {
      console.error("Could not update cart previews:", error);
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(update, 100);
  }
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
})();
