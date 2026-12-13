(() => {
  function initialize(root) {
    if (root.dataset.initialized) return;
    root.dataset.initialized = "true";
    const $ = selector => root.querySelector(selector);
    const canvas = $("[data-preview]");
    const ctx = canvas.getContext("2d");
    const input = $("[data-photo]");
    const remove = $("[data-remove]");
    const zoom = $("[data-zoom]");
    const rotation = $("[data-rotation]");
    const reset = $("[data-reset]");
    const add = $("[data-add]");
    const quantity = $("[data-quantity]");
    const wishes = $("[data-w]");
    const status = $("[data-status]");
    const price = $("[data-price]");
    const previewContainer = $("[data-preview-container]");
    const radios = [...root.querySelectorAll("[data-option-index] input")];
    const variants = [...root.querySelectorAll("[data-variants] option")].map(option => ({
      id: option.value,
      options: JSON.parse(option.dataset.options),
      f: option.dataset.f,
      available: option.dataset.available === "true",
      price: option.dataset.price
    }));
    const proxy = root.dataset.proxyPath;
    const inline = root.dataset.mode === "inline";
    let variant = variants.find(item => item.id === root.dataset.selectedVariant) || variants[0];
    let config = null, mask = null, photo = null, photoFile = null;
    let offsetX = 0, offsetY = 0, drag = null, loading = false, busy = false, maskMessage = "";
    let configRequest = 0, photoRequest = 0;
    let syncInline = () => {};
    const placements = new Map();

    function setStatus(message) { status.textContent = message; }
    let showPrintPreview = () => {};
    const section = root.closest(".shopify-section");
    function setupGallery() {
      if (!section?.querySelector("media-gallery")) return;
      import(root.dataset.galleryUrl).then(({ initializeGallery }) => {
        if (!root.isConnected) return;
        showPrintPreview = initializeGallery(root, section, previewContainer, draw);
        if (photo) showPrintPreview();
      }).catch(error => console.error("Gallery preview failed:", error));
    }
    if (!inline) setupGallery();
    function currentMaskStatus() {
      if (loading) return "Loading print mask…";
      if (maskMessage) return maskMessage;
      return variant && !variant.available ? "This variant is sold out." : "";
    }
    function updateControls() {
      const editable = Boolean(photo && config && mask);
      zoom.disabled = rotation.disabled = reset.disabled = busy || !editable;
      input.disabled = busy;
      remove.disabled = busy || !input.files.length;
      if (quantity) quantity.disabled = busy;
      radios.forEach(radio => { radio.disabled = busy; });
      if (add) {
        add.disabled = busy || loading || !editable || !variant?.available;
        add.textContent = busy ? "Adding…" : "Add to cart";
      }
      syncInline();
    }
    function geometry() {
      return {
        angle: Number(rotation.value) * Math.PI / 180,
        scale: Math.max(config.cropWidth / photo.naturalWidth, config.cropHeight / photo.naturalHeight) * Number(zoom.value)
      };
    }
    function photoFrame() {
      const { angle, scale } = geometry();
      const centerX = config.x + config.cropWidth / 2 + offsetX;
      const centerY = config.y + config.cropHeight / 2 + offsetY;
      const width = photo.naturalWidth * scale, height = photo.naturalHeight * scale;
      const unit = canvas.width / (canvas.clientWidth || canvas.width);
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const point = (x, y) => ({ x: centerX + x * cos - y * sin, y: centerY + x * sin + y * cos });
      return {
        centerX, centerY, unit,
        corners: [point(-width / 2, -height / 2), point(width / 2, -height / 2),
          point(width / 2, height / 2), point(-width / 2, height / 2)],
        rotate: point(0, -height / 2)
      };
    }
    function render(target, handles) {
      target.clearRect(0, 0, canvas.width, canvas.height);
      target.fillStyle = "#fff";
      target.fillRect(0, 0, canvas.width, canvas.height);
      if (!config || !mask) return;
      if (photo) {
        const { angle, scale } = geometry();
        target.save();
        target.translate(config.x + config.cropWidth / 2 + offsetX, config.y + config.cropHeight / 2 + offsetY);
        target.rotate(angle);
        target.scale(scale, scale);
        target.drawImage(photo, -photo.naturalWidth / 2, -photo.naturalHeight / 2);
        target.restore();
      }
      target.drawImage(mask, 0, 0, canvas.width, canvas.height);
      if (!handles || !photo) return;
      const frame = photoFrame();
      target.save();
      target.strokeStyle = "#e97800";
      target.fillStyle = "#fff";
      target.lineWidth = 2 * frame.unit;
      target.setLineDash([6 * frame.unit, 5 * frame.unit]);
      target.beginPath();
      target.moveTo(frame.corners[0].x, frame.corners[0].y);
      frame.corners.slice(1).forEach(point => target.lineTo(point.x, point.y));
      target.closePath();
      target.stroke();
      target.setLineDash([]);
      target.beginPath();
      target.arc(frame.rotate.x, frame.rotate.y, 7 * frame.unit, 0, 2 * Math.PI);
      target.fill();
      target.stroke();
      frame.corners.forEach(point => {
        const size = 12 * frame.unit;
        target.fillRect(point.x - size / 2, point.y - size / 2, size, size);
        target.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
      });
      target.restore();
    }
    function draw() {
      render(ctx, true);
      $("[data-zoom-value]").textContent = `${Math.round(Number(zoom.value) * 100)}%`;
      $("[data-rotation-value]").textContent = `${rotation.value}°`;
    }
    function rememberPlacement() {
      if (variant && photo && config) placements.set(variant.id, {
        offsetX, offsetY, zoom: zoom.value, rotation: rotation.value
      });
    }
    function restorePlacement() {
      const saved = placements.get(variant.id) || { offsetX: 0, offsetY: 0, zoom: "1", rotation: "0" };
      offsetX = saved.offsetX;
      offsetY = saved.offsetY;
      zoom.value = saved.zoom;
      rotation.value = saved.rotation;
      drag = null;
    }
    function imageFrom(url) {
      return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Could not load the mask."));
        image.src = url;
      });
    }
    async function selectVariant(next) {
      rememberPlacement();
      variant = next;
      config = mask = null;
      maskMessage = "";
      const requestId = ++configRequest;
      if (!variant) {
        loading = false;
        price.textContent = "";
        maskMessage = "Choose an available option.";
        setStatus(maskMessage);
        draw();
        updateControls();
        return;
      }
      restorePlacement();
      price.textContent = variant.price;
      if (!/^\/(?:apps|a|tools|community)\/[a-zA-Z0-9_-]+$/.test(proxy)) {
        loading = false;
        maskMessage = "Invalid print app proxy path.";
        setStatus(maskMessage);
        draw();
        updateControls();
        return;
      }
      loading = true;
      setStatus("Loading print mask…");
      draw();
      updateControls();
      try {
        const response = await fetch(`${proxy}/config?variant=${encodeURIComponent(variant.id)}${variant.f}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load the mask.");
        const image = await imageFrom(data.maskUrl);
        if (requestId !== configRequest) return;
        if (image.naturalWidth !== data.width || image.naturalHeight !== data.height) {
          throw new Error("Print mask changed. Select the option again.");
        }
        config = data;
        mask = image;
        canvas.width = data.width;
        canvas.height = data.height;
        loading = false;
        setStatus(currentMaskStatus());
        draw();
        updateControls();
      } catch (error) {
        if (requestId !== configRequest) return;
        console.error(error);
        loading = false;
        maskMessage = error instanceof Error ? error.message : "Could not load the mask.";
        setStatus(maskMessage);
        draw();
        updateControls();
      }
    }
    function selectedVariant() {
      const choices = [...root.querySelectorAll("[data-option-index]")].map(fieldset =>
        fieldset.querySelector("input:checked")?.value
      );
      return choices.length ? variants.find(item => item.options.every((value, index) => value === choices[index])) : variants[0];
    }
    if (variant) {
      root.querySelectorAll("[data-option-index]").forEach(fieldset => {
        const index = Number(fieldset.dataset.optionIndex);
        const radio = [...fieldset.querySelectorAll("input")].find(item => item.value === variant.options[index]);
        if (radio) radio.checked = true;
      });
    }
    radios.forEach(radio => radio.addEventListener("change", () => { void selectVariant(selectedVariant()); }));
    input.addEventListener("change", () => {
      const file = input.files[0];
      const requestId = ++photoRequest;
      photo = photoFile = null;
      placements.clear();
      offsetX = offsetY = 0;
      zoom.value = "1";
      rotation.value = "0";
      drag = null;
      draw();
      updateControls();
      if (!file) return;
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 50 * 1024 * 1024 || !file.size) {
        setStatus("Choose a JPEG, PNG, or WebP up to 50 MB.");
        return;
      }
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        if (requestId !== photoRequest) return;
        photo = image;
        photoFile = file;
        showPrintPreview();
        setStatus(currentMaskStatus());
        draw();
        updateControls();
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        if (requestId !== photoRequest) return;
        setStatus("Could not open this photo.");
        updateControls();
      };
      image.src = url;
    });
    remove.addEventListener("click", () => {
      ++photoRequest;
      photo = photoFile = null;
      input.value = "";
      placements.clear();
      offsetX = offsetY = 0;
      zoom.value = "1";
      rotation.value = "0";
      drag = null;
      setStatus(currentMaskStatus());
      draw();
      updateControls();
    });
    [zoom, rotation].forEach(element => element.addEventListener("input", draw));
    reset.addEventListener("click", () => {
      offsetX = offsetY = 0;
      zoom.value = "1";
      rotation.value = "0";
      draw();
    });
    canvas.addEventListener("pointerdown", event => {
      if (!photo || !config || busy) return;
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) * canvas.width / rect.width;
      const y = (event.clientY - rect.top) * canvas.height / rect.height;
      const frame = photoFrame(), tolerance = 24 * canvas.width / rect.width;
      const near = point => Math.hypot(x - point.x, y - point.y) <= tolerance;
      const mode = near(frame.rotate) ? "rotate" : frame.corners.some(near) ? "scale" : "move";
      drag = {
        mode, x: event.clientX, y: event.clientY, centerX: frame.centerX, centerY: frame.centerY,
        angle: Math.atan2(y - frame.centerY, x - frame.centerX),
        rotation: Number(rotation.value), distance: Math.hypot(x - frame.centerX, y - frame.centerY),
        zoom: Number(zoom.value)
      };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", event => {
      if (!drag) return;
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) * canvas.width / rect.width;
      const y = (event.clientY - rect.top) * canvas.height / rect.height;
      const dx = x - drag.centerX, dy = y - drag.centerY;
      if (drag.mode === "rotate") {
        const degrees = drag.rotation + (Math.atan2(dy, dx) - drag.angle) * 180 / Math.PI;
        rotation.value = Math.round(((degrees + 180) % 360 + 360) % 360 - 180);
      } else if (drag.mode === "scale") {
        zoom.value = Math.max(Number(zoom.min), Math.min(Number(zoom.max), drag.zoom * Math.hypot(dx, dy) / drag.distance));
      } else {
        offsetX += (event.clientX - drag.x) * canvas.width / rect.width;
        offsetY += (event.clientY - drag.y) * canvas.height / rect.height;
        drag.x = event.clientX;
        drag.y = event.clientY;
      }
      draw();
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(type => canvas.addEventListener(type, () => { drag = null; }));
    canvas.addEventListener("wheel", event => {
      if (!photo || !config || busy) return;
      event.preventDefault();
      const direction = Math.sign(event.deltaY);
      if (!direction) return;
      zoom.value = Math.max(Number(zoom.min), Math.min(Number(zoom.max), Number(zoom.value) * (direction < 0 ? 1.1 : 1 / 1.1)));
      draw();
    }, { passive: false });
    window.addEventListener("resize", draw);

    async function thumbnail() {
      const clean = document.createElement("canvas");
      clean.width = canvas.width;
      clean.height = canvas.height;
      render(clean.getContext("2d"), false);
      const scale = Math.min(1, 800 / Math.max(clean.width, clean.height));
      const thumb = document.createElement("canvas");
      thumb.width = Math.round(clean.width * scale);
      thumb.height = Math.round(clean.height * scale);
      thumb.getContext("2d").drawImage(clean, 0, 0, thumb.width, thumb.height);
      return new Promise((resolve, reject) => thumb.toBlob(
        blob => blob ? resolve(blob) : reject(new Error("Could not create preview.")),
        "image/jpeg", 0.85
      ));
    }
    async function uploadPhoto() {
      const preview = await thumbnail();
      const form = new FormData();
      form.set("variant", variant.id);
      form.set("maskVersion", config.updatedAt);
      form.set("format", variant.f);
      form.set("original", photoFile, photoFile.name);
      form.set("preview", preview, "preview.jpg");
      form.set("placement", JSON.stringify({
        offsetX, offsetY, zoom: Number(zoom.value), rotation: Number(rotation.value),
        naturalWidth: photo.naturalWidth, naturalHeight: photo.naturalHeight
      }));
      const uploadResponse = await fetch(`${proxy}/upload`, { method: "POST", body: form });
      const uploaded = await uploadResponse.json();
      if (!uploadResponse.ok || !uploaded.reference) throw new Error(uploaded.error || "Photo upload failed.");
      return uploaded.reference;
    }
    add?.addEventListener("click", async () => {
      if (!photo || !photoFile || !config || !variant?.available || busy) return;
      const count = Number(quantity.value);
      if (!Number.isInteger(count) || count < 1 || count > 99) {
        setStatus("Choose a quantity between 1 and 99.");
        return;
      }
      busy = true;
      setStatus("Uploading your original photo…");
      updateControls();
      try {
        const reference = await uploadPhoto();
        setStatus("Adding to cart…");
        const wish = (wishes.value || "").trim().slice(0, 500);
        const properties = { "Print reference": reference };
        if (wish) properties["Special wishes"] = wish;
        const shopRoot = window.Shopify?.routes?.root || "/";
        const cartResponse = await fetch(`${shopRoot}cart/add.js`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: [{ id: variant.id, quantity: count, properties }] })
        });
        const cart = await cartResponse.json();
        if (!cartResponse.ok) throw new Error(cart.description || "Could not add this item to the cart.");
        window.location.assign(`${shopRoot}cart`);
      } catch (error) {
        console.error(error);
        setStatus(error instanceof Error ? error.message : "Could not add your photo.");
        busy = false;
        updateControls();
      }
    });
    if (!inline) {
      void selectVariant(variant);
      return;
    }
    const productForm = () => section?.querySelector('product-form-component form[action*="/cart/add"]');
    let loadingMessage = "Checking photo customization…";
    const hiddenPayments = new Map();
    section?.querySelectorAll(".shopify-payment-button").forEach(element => {
      hiddenPayments.set(element, element.hidden);
      element.hidden = true;
    });
    const loadingBlocker = event => {
      const form = productForm();
      if (!form) return;
      if (event.type === "click"
        ? event.target.closest('[type="submit"]')?.form !== form
        : event.target !== form) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      root.hidden = false;
      setStatus(loadingMessage);
    };
    ["submit", "click"].forEach(type => window.addEventListener(type, loadingBlocker, true));
    const removeLoadingBlocker = () => {
      ["submit", "click"].forEach(type => window.removeEventListener(type, loadingBlocker, true));
    };
    const unloadEvents = ["shopify:block:unload", "shopify:section:unload"];
    const unloadWhileLoading = event => {
      if (!event.target.contains(root)) return;
      removeLoadingBlocker();
      hiddenPayments.forEach((hidden, element) => { element.hidden = hidden; });
      unloadEvents.forEach(type => document.removeEventListener(type, unloadWhileLoading));
    };
    unloadEvents.forEach(type => document.addEventListener(type, unloadWhileLoading));
    import(root.dataset.inlineUrl).then(({ initializeInline }) => {
      if (!root.isConnected) return;
      syncInline = initializeInline({
        root, section, variants, proxy, productForm, selectVariant, setupGallery, setStatus, hiddenPayments,
        uploadPhoto, updateControls,
        state: () => ({ busy, loading, variant, config, photo, photoFile, maskMessage }),
        setBusy: value => { busy = value; },
        startVariantChange: () => { ++configRequest; loading = true; config = mask = null; updateControls(); },
        variantError: message => { loading = false; maskMessage = message; setStatus(message); updateControls(); },
      });
      removeLoadingBlocker();
      unloadEvents.forEach(type => document.removeEventListener(type, unloadWhileLoading));
    }).catch(error => {
      console.error("Could not load photo customization:", error);
      root.hidden = false;
      loadingMessage = "Photo customization failed.";
      setStatus(loadingMessage);
    });
  }
  function initializeAll(scope) {
    scope.querySelectorAll("[data-photo-print]").forEach(initialize);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initializeAll(document));
  else initializeAll(document);
  document.addEventListener("shopify:section:load", event => initializeAll(event.target));
})();
