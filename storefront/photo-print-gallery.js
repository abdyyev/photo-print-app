export function initializeGallery(root, section, previewContainer, draw) {
  const gallery = section?.querySelector("media-gallery");
  if (!gallery || !previewContainer || gallery.hasAttribute("data-photo-print-gallery")) return () => {};
  gallery.setAttribute("data-photo-print-gallery", "");
  const switcher = document.createElement("div");
  switcher.className = "pp-gallery-switcher";
  switcher.classList.add("sticky-content");
  switcher.setAttribute("role", "group");
  switcher.setAttribute("aria-label", "Product image view");
  const productButton = document.createElement("button");
  productButton.type = "button";
  productButton.textContent = "Product image";
  const previewButton = document.createElement("button");
  previewButton.type = "button";
  previewButton.textContent = "Print preview";
  switcher.append(productButton, previewButton);
  previewContainer.classList.add("pp-gallery-preview");
  previewContainer.classList.add("sticky-content");
  gallery.before(switcher, previewContainer);
  const setPreviewVisible = visible => {
    gallery.classList.toggle("pp-gallery-hidden", visible);
    previewContainer.classList.toggle("pp-gallery-hidden", !visible);
    productButton.setAttribute("aria-pressed", String(!visible));
    previewButton.setAttribute("aria-pressed", String(visible));
    if (visible) draw();
  };
  productButton.addEventListener("click", () => setPreviewVisible(false));
  previewButton.addEventListener("click", () => setPreviewVisible(true));
  setPreviewVisible(false);
  const unload = event => {
    if (!event.target.contains(root)) return;
    gallery.classList.remove("pp-gallery-hidden");
    gallery.removeAttribute("data-photo-print-gallery");
    previewContainer.classList.remove("pp-gallery-preview", "pp-gallery-hidden", "sticky-content");
    root.prepend(previewContainer);
    switcher.remove();
    document.removeEventListener("shopify:block:unload", unload);
    document.removeEventListener("shopify:section:unload", unload);
  };
  document.addEventListener("shopify:block:unload", unload);
  document.addEventListener("shopify:section:unload", unload);
  return () => setPreviewVisible(true);
}
