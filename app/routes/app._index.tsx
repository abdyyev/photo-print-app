import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { data, Form, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { inspectMask } from "../photo-print/mask.server";
import { numericVariant, readForm } from "../photo-print/request.server";
import { formatCandidates, formatKeyFromOptions, parseMaskFilename } from "../photo-print/format.server";

type Variant = {
  id: string;
  title: string;
  product: { title: string };
  selectedOptions: { name: string; value: string }[];
  formatKey: string | null;
};
type ProductResponse = {
  data?: {
    productVariants?: { nodes: Variant[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } };
  };
  errors?: { message: string }[];
};

function FormatThumbnail({ id }: { id: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | null = null;
    async function load() {
      try {
        const response = await fetch(`/app/format-image/${id}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Could not load the mask.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      } catch (error) {
        if (!controller.signal.aborted) { console.error(error); setFailed(true); }
      }
    }
    void load();
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id]);
  if (failed) return <p>Preview unavailable.</p>;
  if (!src) return <div style={{ width: 56, height: 56, background: "#f1f1f1", borderRadius: 4 }} />;
  return <img src={src} alt="Format mask preview" width={56} height={56} style={{ border: "1px solid #d0d4d8", borderRadius: 4, objectFit: "contain", background: "repeating-conic-gradient(#ececec 0% 25%, #ffffff 0% 50%) 0 / 16px 16px" }} />;
}

function VariantThumbnail({ variantId }: { variantId: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | null = null;
    async function load() {
      try {
        const response = await fetch(`/app/mask-image/${variantId}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Could not load the mask.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      } catch (error) {
        if (!controller.signal.aborted) { console.error(error); setFailed(true); }
      }
    }
    void load();
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [variantId]);
  if (failed) return <p>Preview unavailable.</p>;
  if (!src) return <div style={{ width: 56, height: 56, background: "#f1f1f1", borderRadius: 4 }} />;
  return <img src={src} alt="Saved mask preview" width={56} height={56} style={{ border: "1px solid #d0d4d8", borderRadius: 4, objectFit: "contain", background: "repeating-conic-gradient(#ececec 0% 25%, #ffffff 0% 50%) 0 / 16px 16px" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);

  const allVariants: Variant[] = [];
  let variantCursor: string | null = null;
  let variantTotal = 0;
  do {
    const response = await admin.graphql(
      `#graphql
        query PhotoPrintVariants($after: String) {
          productVariants(first: 250, after: $after) {
            nodes { id title product { title } selectedOptions { name value } }
            pageInfo { hasNextPage endCursor }
          }
        }`,
      { variables: { after: variantCursor } },
    );
    const body: ProductResponse = await response.json();
    if (!response.ok || body.errors?.length || !body.data?.productVariants) {
      console.error("Could not load product variants:", body.errors);
      throw new Response("Could not load products from Shopify.", { status: 502 });
    }
    allVariants.push(...body.data.productVariants.nodes);
    variantTotal += body.data.productVariants.nodes.length;
    variantCursor = body.data.productVariants.pageInfo.hasNextPage ? body.data.productVariants.pageInfo.endCursor : null;
  } while (variantCursor && variantTotal < 10000);

  const manualMasks = await db.printMask.findMany({ where: { shop: session.shop }, select: { variantId: true } });
  const formatMasks = await db.formatMask.findMany({ where: { shop: session.shop }, select: { id: true, key: true, updatedAt: true }, orderBy: { key: "asc" } });
  const formatKeys = new Set(formatMasks.map(mask => mask.key));

  const nodes = allVariants.map(variant => ({
    ...variant,
    formatKey: formatKeyFromOptions(variant.selectedOptions || []),
  }));

  const configured = manualMasks.map(mask => mask.variantId);
  const formatMaskIdByKey = new Map(formatMasks.map(mask => [mask.key, mask.id]));
  const formatMaskIdByVariant = new Map<string, string>();
  const formatConfigured = nodes
    .map(variant => variant.id.split("/").pop() || "")
    .filter(id => {
      const variant = nodes.find(node => node.id.endsWith(id));
      if (!variant?.formatKey) return false;
      const candidate = formatCandidates(variant.formatKey).find(key => formatKeys.has(key));
      if (candidate && formatMaskIdByKey.get(candidate)) {
        formatMaskIdByVariant.set(id, formatMaskIdByKey.get(candidate)!);
        return true;
      }
      return false;
    });

  // Missing masks report: scan all custom products.
  const productTitlesByKey = new Map<string, Set<string>>();
  const missingByKey = new Map<string, Set<string>>();
  let cursor: string | null = null;
  let total = 0;
  do {
    const reportResponse = await admin.graphql(
      `#graphql
        query PhotoPrintAllVariants($after: String) {
          productVariants(first: 250, after: $after) {
            nodes {
              id
              product { title metafield(namespace: "photo_print", key: "custom") { value } }
              selectedOptions { name value }
            }
            pageInfo { hasNextPage endCursor }
          }
        }`,
      { variables: { after: cursor } },
    );
    const reportBody: { data?: { productVariants?: { nodes: { id: string; product: { title: string; metafield: { value: string } | null }; selectedOptions: { name: string; value: string }[] }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }; errors?: { message: string }[] } = await reportResponse.json();
    if (!reportResponse.ok || reportBody.errors?.length || !reportBody.data?.productVariants) break;
    for (const node of reportBody.data.productVariants.nodes) {
      if (node.product.metafield?.value !== "true") continue;
      const key = formatKeyFromOptions(node.selectedOptions || []);
      if (!key) continue;
      for (const candidate of formatCandidates(key)) {
        let set = productTitlesByKey.get(candidate);
        if (!set) { set = new Set(); productTitlesByKey.set(candidate, set); }
        set.add(node.product.title);
      }
      const covered = formatCandidates(key).some(candidate => formatKeys.has(candidate));
      if (!covered) {
        let set = missingByKey.get(key);
        if (!set) { set = new Set(); missingByKey.set(key, set); }
        set.add(node.product.title);
      }
    }
    total += reportBody.data.productVariants.nodes.length;
    cursor = reportBody.data.productVariants.pageInfo.hasNextPage ? reportBody.data.productVariants.pageInfo.endCursor : null;
  } while (cursor && total < 10000);

  return {
    variants: { nodes, pageInfo: { hasNextPage: false, endCursor: null } },
    configured,
    formatConfigured,
    formatMaskIdByVariant: Object.fromEntries(formatMaskIdByVariant),
    masks: formatMasks.map(mask => ({
      ...mask,
      updatedAt: mask.updatedAt.toISOString(),
      products: [...(productTitlesByKey.get(mask.key) || [])].sort(),
    })),
    missing: [...missingByKey.entries()]
      .map(([key, titles]) => ({ key, filename: `${key}-mask.png`, products: [...titles].sort() }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const contentType = request.headers.get("content-type")?.toLowerCase() || "";
  const isMultipart = contentType.startsWith("multipart/form-data;");
  const form = isMultipart ? await readForm(request, 200 * 1024 * 1024) : await request.formData();

  if (form.get("intent") === "unassign-format") {
    const key = String(form.get("key") || "");
    if (!/^[a-z0-9][a-z0-9-]{0,200}$/i.test(key)) return data({ message: "Invalid format key.", ok: false }, { status: 400 });
    await db.formatMask.deleteMany({ where: { shop: session.shop, key } });
    return data({ message: `Removed ${key}.`, ok: true });
  }

  if (form.get("intent") === "unassign-variant") {
    const variantId = numericVariant(form.get("variant"));
    await db.printMask.deleteMany({ where: { shop: session.shop, variantId } });
    return data({ message: "Mask removed for this variant.", ok: true });
  }

  if (form.get("intent") === "bulk") {
    const files = form.getAll("mask").filter((entry): entry is File => entry instanceof File);
    if (!files.length) return data({ message: "Choose one or more PNG mask files.", ok: false }, { status: 400 });
    let saved = 0;
    const skipped: string[] = [];
    for (const file of files) {
      if (!/\.png$/i.test(file.name) || file.size < 1 || file.size > 6 * 1024 * 1024) {
        skipped.push(`${file.name} (PNG up to 6 MB)`);
        continue;
      }
      const key = parseMaskFilename(file.name, "");
      if (!key) {
        skipped.push(`${file.name} (unrecognized name)`);
        continue;
      }
      const image = Buffer.from(await file.arrayBuffer());
      let bounds: Awaited<ReturnType<typeof inspectMask>>;
      try {
        bounds = await inspectMask(image);
      } catch {
        skipped.push(`${file.name} (invalid transparent print area)`);
        continue;
      }
      await db.formatMask.upsert({
        where: { shop_key: { shop: session.shop, key } },
        create: { shop: session.shop, key, image, ...bounds },
        update: { image, ...bounds },
      });
      saved++;
    }
    return data({ message: `Saved ${saved} format mask${saved === 1 ? "" : "s"}.${skipped.length ? ` Skipped ${skipped.length}: ${skipped.join(", ")}` : ""}`, ok: true });
  }

  // Manual single upload (optionally save as shared format).
  const variantId = numericVariant(form.get("variant"));
  const file = form.get("mask");
  if (!(file instanceof File) || file.size < 1 || file.size > 6 * 1024 * 1024) {
    return data({ message: "Choose a PNG mask up to 6 MB.", ok: false }, { status: 400 });
  }
  const asFormat = form.get("as_format") === "1";
  const formatKey = String(form.get("format_key") || "");
  if (asFormat && !/^[a-z0-9][a-z0-9-]{0,200}$/i.test(formatKey)) {
    return data({ message: "Select a variant with a valid format before saving as a shared mask.", ok: false }, { status: 400 });
  }
  const image = Buffer.from(await file.arrayBuffer());
  let bounds: Awaited<ReturnType<typeof inspectMask>>;
  try {
    bounds = await inspectMask(image);
  } catch {
    return data({ message: "Use a PNG with one transparent print area of at least 16 × 16 pixels.", ok: false }, { status: 400 });
  }
  if (asFormat) {
    await db.formatMask.upsert({
      where: { shop_key: { shop: session.shop, key: formatKey } },
      create: { shop: session.shop, key: formatKey, image, ...bounds },
      update: { image, ...bounds },
    });
    return data({ message: `Saved shared format mask ${formatKey}.`, ok: true });
  }
  const verify = await admin.graphql(
    `#graphql
      query PhotoPrintVariant($id: ID!) { productVariant(id: $id) { id } }`,
    { variables: { id: `gid://shopify/ProductVariant/${variantId}` } },
  );
  const verifyResult: { data?: { productVariant: { id: string } | null }; errors?: { message: string }[] } = await verify.json();
  if (!verify.ok || verifyResult.errors?.length) {
    return data({ message: "Could not verify the Shopify variant.", ok: false }, { status: 502 });
  }
  if (!verifyResult.data?.productVariant) {
    return data({ message: "The selected variant no longer exists.", ok: false }, { status: 400 });
  }
  await db.printMask.upsert({
    where: { shop_variantId: { shop: session.shop, variantId } },
    create: { shop: session.shop, variantId, image, ...bounds },
    update: { image, ...bounds },
  });
  return data({ message: "Mask saved for this variant.", ok: true });
}

export default function Masks() {
  const { variants, configured, formatConfigured, formatMaskIdByVariant, masks, missing } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [saveAsFormat, setSaveAsFormat] = useState(false);
  const [filter, setFilter] = useState("");
  const [variantSearch, setVariantSearch] = useState("");
  const [showSaved, setShowSaved] = useState(false);
  const [showNotSaved, setShowNotSaved] = useState(false);

  const configuredSet = new Set(configured);
  const formatSet = new Set(formatConfigured);
  const selectedVariant = variants.nodes.find(variant => (variant.id.split("/").pop() || "") === selectedVariantId);
  const selectedFormatKey = selectedVariant?.formatKey || null;
  const selectedHasManual = selectedVariantId !== "" && configuredSet.has(selectedVariantId);
  const selectedHasFormat = selectedVariantId !== "" && formatSet.has(selectedVariantId);
  const selectedFormatMaskId = formatMaskIdByVariant[selectedVariantId] || null;

  const filtered = filter.trim()
    ? missing.filter(item => item.products.some(product => product.toLowerCase().includes(filter.trim().toLowerCase())))
    : missing;

  const visibleVariants = variants.nodes.filter(variant => {
    const id = variant.id.split("/").pop() || "";
    const saved = configuredSet.has(id) || formatSet.has(id);
    if (showSaved && !saved) return false;
    if (showNotSaved && saved) return false;
    if (variantSearch.trim() &&
        !`${variant.product.title} ${variant.title}`.toLowerCase().includes(variantSearch.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <s-page heading="Photo print masks">
      <s-section heading="Assign a mask to one variant (override)">
        <p>Upload a mask for a specific variant. Tick &quot;Save as shared format mask&quot; to store it under the auto-generated name so it covers every matching product.</p>
        <fetcher.Form method="post" encType="multipart/form-data">
          <p>
            <label htmlFor="variant-search">Search variants</label><br />
            <input id="variant-search" type="text" value={variantSearch} onChange={event => setVariantSearch(event.target.value)} placeholder="Product or variant name" />
          </p>
          <p>
            <label>
              <input type="checkbox" checked={showSaved} onChange={event => setShowSaved(event.target.checked)} />
              {" "}Saved
            </label>{" "}
            <label>
              <input type="checkbox" checked={showNotSaved} onChange={event => setShowNotSaved(event.target.checked)} />
              {" "}Not saved
            </label>
          </p>
          <p>
            <label htmlFor="variant">Product variant</label><br />
            <select id="variant" name="variant" required value={selectedVariantId} onChange={event => setSelectedVariantId(event.target.value)} size={50}>
              <option value="" disabled>Choose a variant</option>
              {visibleVariants.map(variant => {
                const id = variant.id.split("/").pop() || "";
                const saved = configuredSet.has(id) || formatSet.has(id);
                return <option key={variant.id} value={id}>{variant.product.title} — {variant.title}{saved ? " (mask saved)" : ""}</option>;
              })}
            </select>
          </p>
          {selectedFormatKey && (
            <p>Needed file name: <code>{selectedFormatKey}-mask.png</code></p>
          )}
          <p><label htmlFor="mask">Transparent PNG mask</label><br /><input id="mask" name="mask" type="file" accept="image/png" required /></p>
          {selectedFormatKey && (
            <p>
              <input type="hidden" name="format_key" value={selectedFormatKey} />
              <label>
                <input type="checkbox" name="as_format" value="1" checked={saveAsFormat} onChange={event => setSaveAsFormat(event.target.checked)} />
                {" "}Save as shared format mask (use the name above for all matching products)
              </label>
            </p>
          )}
          <button type="submit" disabled={fetcher.state !== "idle"}>{fetcher.state === "idle" ? "Save mask" : "Saving…"}</button>
        </fetcher.Form>
        {fetcher.data?.message && <p role="status">{fetcher.data.message}</p>}
        {selectedHasManual && (
          <div style={{ display: "flex", alignItems: "center", gap: "16px", marginTop: "16px" }}>
            <VariantThumbnail variantId={selectedVariantId} />
            <div>
              <p style={{ margin: 0 }}>Mask saved for this variant</p>
              <Form method="post">
                <input type="hidden" name="intent" value="unassign-variant" />
                <input type="hidden" name="variant" value={selectedVariantId} />
                <button type="submit">Unassign</button>
              </Form>
            </div>
          </div>
        )}
        {selectedHasFormat && !selectedHasManual && (
          <div style={{ display: "flex", alignItems: "center", gap: "16px", marginTop: "16px" }}>
            {selectedFormatMaskId && <FormatThumbnail id={selectedFormatMaskId} />}
            <div>
              <p style={{ margin: 0 }}>This variant uses a shared format mask.</p>
            </div>
          </div>
        )}
      </s-section>


      <s-section heading="Upload masks in bulk">
        <p>Select one or more mask PNG files at once. Each file name must be a recognized format key ending in <code>-mask.png</code> (for example <code>luster-6x13-L-mask.png</code> or <code>6x13-mask.png</code>).</p>
        <fetcher.Form method="post" encType="multipart/form-data">
          <input type="hidden" name="intent" value="bulk" />
          <p><label htmlFor="masks">Mask PNG files</label><br /><input id="masks" name="mask" type="file" accept="image/png" multiple required /></p>
          <button type="submit" disabled={fetcher.state !== "idle"}>{fetcher.state === "idle" ? "Upload masks" : "Uploading…"}</button>
        </fetcher.Form>
        {fetcher.data?.message && <p role="status">{fetcher.data.message}</p>}
      </s-section>


      <s-section heading="Missing masks">
        <p>These custom products need a mask but none is uploaded yet. Create each file below, then select them all above and upload at once.</p>
        <p><label htmlFor="missing-filter">Filter by product</label>{" "}<input id="missing-filter" type="text" value={filter} onChange={event => setFilter(event.target.value)} placeholder="Product name" /></p>
        {filtered.length === 0 ? (
          <p>{filter ? "No missing masks match that product." : "Every custom product has a matching mask."}</p>
        ) : (
          <ul style={{ paddingLeft: "20px", margin: 0 }}>
            {filtered.map(item => (
              <li key={item.key} style={{ marginBottom: "10px" }}>
                <code>{item.filename}</code>{" "}
                <button type="button" onClick={() => navigator.clipboard.writeText(item.filename)}>Copy</button>
                <div style={{ color: "#53636e", fontSize: ".9em" }}>Used by: {item.products.join(", ")}</div>
              </li>
            ))}
          </ul>
        )}
      </s-section>


      <s-section heading="Saved format masks">
        {masks.length === 0 ? (
          <p>No format masks yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {masks.map(mask => (
              <div key={mask.id} style={{ display: "flex", alignItems: "flex-start", gap: "14px" }}>
                <FormatThumbnail id={mask.id} />
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0 }}>{mask.key}</p>
                  {mask.products.length > 0 && (
                    <p style={{ margin: "4px 0 0", color: "#53636e", fontSize: ".9em" }}>
                      Used by: {mask.products.join(", ")}
                    </p>
                  )}
                  <Form method="post">
                    <input type="hidden" name="intent" value="unassign-format" />
                    <input type="hidden" name="key" value={mask.key} />
                    <button type="submit">Unassign</button>
                  </Form>
                </div>
              </div>
            ))}
          </div>
        )}
      </s-section>

    </s-page>
  );
}

export const headers: HeadersFunction = args => boundary.headers(args);
