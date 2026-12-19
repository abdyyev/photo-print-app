import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { data, Form, Link, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { inspectMask } from "../photo-print/mask.server";
import { numericVariant, readForm } from "../photo-print/request.server";
import { formatCandidates, formatKeyFromOptions } from "../photo-print/format.server";

type Variant = { id: string; title: string; product: { title: string }; selectedOptions: { name: string; value: string }[]; formatKey: string | null };
type ProductResponse = {
  data?: { productVariants?: { nodes: Variant[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } };
  errors?: { message: string }[];
};

function MaskThumbnail({ variantId }: { variantId: string }) {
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
        if (!controller.signal.aborted) {
          console.error(error);
          setFailed(true);
        }
      }
    }
    void load();
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [variantId]);

  if (failed) return <p>Mask preview unavailable.</p>;
  if (!src) return <div style={{ width: 64, height: 64, background: "#f1f1f1", borderRadius: 4 }} />;
  return (
    <img
      src={src}
      alt="Saved mask preview"
      width={64}
      height={64}
      style={{
        border: "1px solid #d0d4d8",
        borderRadius: "4px",
        objectFit: "contain",
        background: "repeating-conic-gradient(#ececec 0% 25%, #ffffff 0% 50%) 0 / 16px 16px",
      }}
    />
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const after = new URL(request.url).searchParams.get("after");
  const response = await admin.graphql(
    `#graphql
      query PhotoPrintVariants($after: String) {
        productVariants(first: 50, after: $after) {
          nodes { id title product { title } selectedOptions { name value } }
          pageInfo { hasNextPage endCursor }
        }
      }`,
    { variables: { after } },
  );
  const body: ProductResponse = await response.json();
  if (!response.ok || body.errors?.length || !body.data?.productVariants) {
    console.error("Could not load product variants:", body.errors);
    throw new Response("Could not load products from Shopify.", { status: 502 });
  }
  const masks = await db.printMask.findMany({ where: { shop: session.shop }, select: { variantId: true } });
  const formatMasks = await db.formatMask.findMany({ where: { shop: session.shop }, select: { key: true } });
  const formatKeys = new Set(formatMasks.map(mask => mask.key));
  const nodes = body.data.productVariants.nodes.map(variant => ({
    ...variant,
    formatKey: formatKeyFromOptions(variant.selectedOptions || []),
  }));
  const formatConfigured = nodes
    .map(variant => variant.id.split("/").pop() || "")
    .filter(id => {
      const variant = nodes.find(node => node.id.endsWith(id));
      return variant?.formatKey ? formatCandidates(variant.formatKey).some(candidate => formatKeys.has(candidate)) : false;
    });
  return {
    variants: { ...body.data.productVariants, nodes },
    configured: masks.map(mask => mask.variantId),
    formatConfigured,
    after,
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const contentType = request.headers.get("content-type")?.toLowerCase() || "";
  const isMultipart = contentType.startsWith("multipart/form-data;");
  const form = isMultipart ? await readForm(request, 8 * 1024 * 1024) : await request.formData();
  const variantId = numericVariant(form.get("variant"));
  if (form.get("intent") === "unassign") {
    await db.printMask.deleteMany({ where: { shop: session.shop, variantId } });
    return data({ message: "Mask removed for this variant.", ok: true });
  }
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
  } catch (error) {
    console.error("Mask validation failed:", error);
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
  const response = await admin.graphql(
    `#graphql
      query PhotoPrintVariant($id: ID!) { productVariant(id: $id) { id } }`,
    { variables: { id: `gid://shopify/ProductVariant/${variantId}` } },
  );
  const result: { data?: { productVariant: { id: string } | null }; errors?: { message: string }[] } = await response.json();
  if (!response.ok || result.errors?.length) {
    console.error("Could not verify product variant:", result.errors);
    return data({ message: "Could not verify the Shopify variant.", ok: false }, { status: 502 });
  }
  if (!result.data?.productVariant) {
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
  const { variants, configured, formatConfigured, after } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [saveAsFormat, setSaveAsFormat] = useState(false);
  const configuredSet = new Set(configured);
  const formatSet = new Set(formatConfigured);
  const selectedHasManual = selectedVariantId !== "" && configuredSet.has(selectedVariantId);
  const selectedHasFormat = selectedVariantId !== "" && formatSet.has(selectedVariantId);
  const selectedVariant = variants.nodes.find(variant => (variant.id.split("/").pop() || "") === selectedVariantId);
  const selectedFormatKey = selectedVariant?.formatKey || null;
  return (
    <s-page heading="Photo print masks">
      <s-section heading="Assign a mask to a variant">
        <p>Choose a product variant and upload its PNG mask. The transparent area is the print area and can be any single shape (rectangle, circle, heart, etc.).</p>
        <fetcher.Form method="post" encType="multipart/form-data">
          <p>
            <label htmlFor="variant">Product variant</label><br />
            <select id="variant" name="variant" required value={selectedVariantId} onChange={event => setSelectedVariantId(event.target.value)}>
              <option value="" disabled>Choose a variant</option>
              {variants.nodes.map(variant => {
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
            <MaskThumbnail key={selectedVariantId} variantId={selectedVariantId} />
            <div>
              <p style={{ margin: 0 }}>Mask saved for this variant</p>
              <Form method="post">
                <input type="hidden" name="intent" value="unassign" />
                <input type="hidden" name="variant" value={selectedVariantId} />
                <button type="submit">Unassign</button>
              </Form>
            </div>
          </div>
        )}
        {selectedHasFormat && !selectedHasManual && (
          <p style={{ marginTop: "16px" }}>Mask saved via format (manage it on the Formats page).</p>
        )}
        <p>
          {after && <Link to="/app">First variants</Link>}
          {after && variants.pageInfo.hasNextPage && " · "}
          {variants.pageInfo.hasNextPage && <Link to={`/app?after=${encodeURIComponent(variants.pageInfo.endCursor || "")}`}>Next variants</Link>}
        </p>
      </s-section>
      <s-section heading="Storefront setup">
        <p>Add the Photo print app block to your product template. Use its variant selector, price, and Add to cart button; remove the theme’s separate variant picker, price, and buy buttons on this template to avoid conflicting selections or unpersonalized orders.</p>
        <p>Use a separate mask for every variant. Customer photos and placement previews expire after 30 days.</p>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = args => boundary.headers(args);
