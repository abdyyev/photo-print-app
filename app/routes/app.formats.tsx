import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { data, Form, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { inspectMask } from "../photo-print/mask.server";
import { parseMaskFilename, formatCandidates, formatKeyFromOptions } from "../photo-print/format.server";
import { readForm } from "../photo-print/request.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const masks = await db.formatMask.findMany({
    where: { shop: session.shop },
    orderBy: { key: "asc" },
    select: { id: true, key: true, updatedAt: true },
  });
  const savedKeys = new Set(masks.map(mask => mask.key));

  const productTitlesByKey = new Map<string, Set<string>>();
  const missingByKey = new Map<string, Set<string>>();
  let after: string | null = null;
  let total = 0;
  do {
    const response = await admin.graphql(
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
      { variables: { after } },
    );
    const body: { data?: { productVariants?: { nodes: { id: string; product: { title: string; metafield: { value: string } | null }; selectedOptions: { name: string; value: string }[] }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }; errors?: { message: string }[] } = await response.json();
    if (!response.ok || body.errors?.length || !body.data?.productVariants) break;
    for (const node of body.data.productVariants.nodes) {
      if (node.product.metafield?.value !== "true") continue;
      const key = formatKeyFromOptions(node.selectedOptions || []);
      if (!key) continue;
      for (const candidate of formatCandidates(key)) {
        let set = productTitlesByKey.get(candidate);
        if (!set) { set = new Set(); productTitlesByKey.set(candidate, set); }
        set.add(node.product.title);
      }
      const covered = formatCandidates(key).some(candidate => savedKeys.has(candidate));
      if (!covered) {
        let set = missingByKey.get(key);
        if (!set) { set = new Set(); missingByKey.set(key, set); }
        set.add(node.product.title);
      }
    }
    total += body.data.productVariants.nodes.length;
    after = body.data.productVariants.pageInfo.hasNextPage ? body.data.productVariants.pageInfo.endCursor : null;
  } while (after && total < 10000);

  return {
    masks: masks.map(mask => ({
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
  const { session } = await authenticate.admin(request);
  const contentType = request.headers.get("content-type")?.toLowerCase() || "";
  const isMultipart = contentType.startsWith("multipart/form-data;");
  const form = isMultipart ? await readForm(request, 200 * 1024 * 1024) : await request.formData();

  if (form.get("intent") === "unassign") {
    const key = String(form.get("key") || "");
    if (!/^[a-z0-9][a-z0-9-]{0,200}$/i.test(key)) return data({ message: "Invalid format key.", ok: false }, { status: 400 });
    await db.formatMask.deleteMany({ where: { shop: session.shop, key } });
    return data({ message: `Removed ${key}.`, ok: true });
  }

  const files = form.getAll("mask").filter((entry): entry is File => entry instanceof File);
  if (!files.length) return data({ message: "Choose one or more PNG mask files.", ok: false }, { status: 400 });
  const defaultMaterial = String(form.get("default_material") || "").trim();

  let saved = 0;
  const skipped: string[] = [];
  for (const file of files) {
    if (!/\.png$/i.test(file.name) || file.size < 1 || file.size > 6 * 1024 * 1024) {
      skipped.push(`${file.name} (PNG up to 6 MB)`);
      continue;
    }
    const key = parseMaskFilename(file.name, defaultMaterial);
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

export default function Formats() {
  const { masks, missing } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [filter, setFilter] = useState("");
  const filtered = filter.trim()
    ? missing.filter(item => item.products.some(product => product.toLowerCase().includes(filter.trim().toLowerCase())))
    : missing;
  return (
    <s-page heading="Format masks">
      <s-section heading="Upload format masks in bulk">
        <p>Select many mask PNG files at once. Each file name defines the format, for example <code>satin-10x13-P-mask.png</code> (paper, size, orientation). If files have no paper prefix, fill in a default paper below.</p>
        <fetcher.Form method="post" encType="multipart/form-data">
          <p><label htmlFor="masks">Mask PNG files</label><br /><input id="masks" name="mask" type="file" accept="image/png" multiple required /></p>
          <p><label htmlFor="default_material">Default paper (optional)</label><br /><input id="default_material" name="default_material" type="text" placeholder="e.g. luster" /></p>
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
                    <input type="hidden" name="intent" value="unassign" />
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
