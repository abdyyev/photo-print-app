export function initializeInline({
  root, section, variants, proxy, productForm, selectVariant, setupGallery, setStatus, hiddenPayments,
  uploadPhoto, updateControls, resetPhoto, state, setBusy, startVariantChange, variantError,
}) {
  let active = null, replaying = false, changeNumber = 0, loadError = "";
  let referenceField = null;
  let wishField = null;
  const disabledButtons = new Map();
  function blockedMessage() {
    if (active === null) return loadError || "Checking photo customization. Please wait.";
    const { busy, loading, variant, config, photo, photoFile, maskMessage } = state();
    if (busy) return "Uploading your original photo…";
    if (loading) return "Loading print mask. Please wait.";
    if (!variant || !config || !photo || !photoFile || !variant.available) {
      return maskMessage || "Choose a photo and an available print option before adding to cart.";
    }
    return "";
  }
  function restoreButton(button, original) {
    button.classList.remove("pp-inline-unavailable");
    if (original === null) button.removeAttribute("aria-disabled");
    else button.setAttribute("aria-disabled", original);
    disabledButtons.delete(button);
  }
  function syncButtons() {
    // Horizon owns the native disabled state; keep its stock and quantity checks intact.
    const blocked = active !== false && Boolean(blockedMessage());
    const buttons = productForm()?.querySelectorAll('button[type="submit"], button:not([type]), input[type="submit"], input[type="image"]') || [];
    for (const [button, original] of disabledButtons) {
      if (!blocked || !button.isConnected || !productForm()?.contains(button)) restoreButton(button, original);
    }
    if (!blocked) return;
    for (const button of buttons) {
      if (!disabledButtons.has(button)) disabledButtons.set(button, button.getAttribute("aria-disabled"));
      if (!button.classList.contains("pp-inline-unavailable")) button.classList.add("pp-inline-unavailable");
      if (button.getAttribute("aria-disabled") !== "true") button.setAttribute("aria-disabled", "true");
    }
  }
  function hideAcceleratedCheckout() {
    section?.querySelectorAll(".shopify-payment-button").forEach(element => {
      if (!hiddenPayments.has(element)) hiddenPayments.set(element, element.hidden);
      if (!element.hidden) element.hidden = true;
    });
  }
  function restoreAcceleratedCheckout() {
    hiddenPayments.forEach((hidden, element) => { element.hidden = hidden; });
    hiddenPayments.clear();
  }
  async function onSubmit(event) {
    if (event.target !== productForm() || replaying || active === false) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    root.hidden = false;
    const message = blockedMessage();
    if (message) {
      setStatus(message);
      return;
    }
    const { variant } = state();
    const form = event.target;
    if (form.querySelector('[name="id"]')?.value !== variant.id) {
      setStatus("The selected option is still updating. Please try again.");
      return;
    }
    const requestVariant = variant.id;
    const requestChange = changeNumber;
    const submitter = event.submitter;
    setBusy(true);
    setStatus("Uploading your original photo…");
    updateControls();
    try {
      const reference = await uploadPhoto();
      if (!form.isConnected || changeNumber !== requestChange ||
          form.querySelector('[name="id"]')?.value !== requestVariant) {
        throw new Error("The product option changed. Please add your photo again.");
      }
      form.querySelectorAll('input[name="properties[Print reference]"]').forEach(field => field.remove());
      form.querySelectorAll('input[name="properties[Special wishes]"]').forEach(field => field.remove());
      referenceField = document.createElement("input");
      referenceField.type = "hidden";
      referenceField.name = "properties[Print reference]";
      referenceField.value = reference;
      form.appendChild(referenceField);
      const wish = (root.querySelector("[data-w]")?.value || "").trim().slice(0, 500);
      if (wish) {
        wishField = document.createElement("input");
        wishField.type = "hidden";
        wishField.name = "properties[Special wishes]";
        wishField.value = wish;
        form.appendChild(wishField);
      }
      replaying = true;
      try {
        if (submitter?.isConnected && submitter.form === form) form.requestSubmit(submitter);
        else form.requestSubmit();
      } finally {
        replaying = false;
      }
      resetPhoto();
      setStatus("Photo uploaded. Check your cart for the item.");
    } catch (error) {
      console.error(error);
      setStatus(error instanceof Error ? error.message : "Could not add your photo to the cart.");
    } finally {
      setBusy(false);
      updateControls();
    }
  }
  function onClick(event) {
    if (replaying || active === false || !(event.target instanceof Element)) return;
    const button = event.target.closest('button, input[type="submit"], input[type="image"]');
    if (!button || button.form !== productForm() || !["submit", "image"].includes(button.type)) return;
    const message = blockedMessage();
    if (!message) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    root.hidden = false;
    setStatus(message);
  }
  async function onProductSelect(event) {
    if (active !== true || !section?.contains(event.target)) return;
    const request = ++changeNumber;
    startVariantChange();
    setStatus("Loading print mask…");
    try {
      const result = await event.promise;
      if (request !== changeNumber) return;
      const id = String(result?.variant?.id ?? result?.detail?.resource?.id ?? "").split("/").pop();
      await selectVariant(variants.find(item => item.id === id));
    } catch (error) {
      if (request !== changeNumber) return;
      console.error("Could not update the selected product option:", error);
      variantError("Could not update the selected option. Please try again.");
    }
  }
  window.addEventListener("submit", onSubmit, true);
  window.addEventListener("click", onClick, true);
  section?.addEventListener("shopify:product:select", onProductSelect);
  const observer = new MutationObserver(() => {
    if (active !== false) hideAcceleratedCheckout();
    syncButtons();
  });
  if (section) observer.observe(section, { childList: true, subtree: true });
  hideAcceleratedCheckout();
  syncButtons();
  const unload = event => {
    if (!event.target.contains(root)) return;
    window.removeEventListener("submit", onSubmit, true);
    window.removeEventListener("click", onClick, true);
    section?.removeEventListener("shopify:product:select", onProductSelect);
    observer.disconnect();
    referenceField?.remove();
    wishField?.remove();
    restoreAcceleratedCheckout();
    for (const [button, original] of disabledButtons) restoreButton(button, original);
    document.removeEventListener("shopify:block:unload", unload);
    document.removeEventListener("shopify:section:unload", unload);
  };
  document.addEventListener("shopify:block:unload", unload);
  document.addEventListener("shopify:section:unload", unload);
  (async () => {
    try {
      if (!section || !productForm() || !variants.length || !/^\/(?:apps|a|tools|community)\/[a-zA-Z0-9_-]+$/.test(proxy)) {
        throw new Error("Photo Print could not find the Horizon product form.");
      }
      active = true;
      root.hidden = false;
      setupGallery();
      hideAcceleratedCheckout();
      const selectedId = productForm()?.querySelector('[name="id"]')?.value;
      await selectVariant(variants.find(item => item.id === selectedId));
    } catch (error) {
      console.error(error);
      root.hidden = false;
      loadError = error instanceof Error ? error.message : "Could not load photo customization.";
      setStatus(loadError);
      syncButtons();
    }
  })();
  return syncButtons;
}
