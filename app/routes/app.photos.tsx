import { useEffect, useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { data, Form, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { deletePrivate } from "../photo-print/cloudinary.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const reference = new URL(request.url).searchParams.get("reference")?.trim() || "";
  const uploads = await db.printUpload.findMany({
    where: {
      shop: session.shop, ready: true, expiresAt: { gt: new Date() },
      ...(reference ? { id: reference } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, variantId: true, originalFormat: true, createdAt: true, expiresAt: true, placement: true },
  });
  return {
    reference,
    uploads: uploads.map(upload => ({
      ...upload, createdAt: upload.createdAt.toISOString(), expiresAt: upload.expiresAt.toISOString(),
    })),
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const id = String(form.get("id") || "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return data({ message: "Invalid print reference.", ok: false }, { status: 400 });
  const upload = await db.printUpload.findFirst({
    where: { id, shop: session.shop },
    select: { originalId: true, previewId: true },
  });
  if (!upload) return data({ message: "Photo not found.", ok: false }, { status: 404 });
  const results = await Promise.allSettled([deletePrivate(upload.originalId), deletePrivate(upload.previewId)]);
  if (results.some(result => result.status === "rejected")) {
    console.error("Manual photo delete failed:", results);
    return data({ message: "Could not delete the photo from storage. Please try again.", ok: false }, { status: 502 });
  }
  await db.printUpload.deleteMany({ where: { id, shop: session.shop } });
  return data({ message: "Photo deleted.", ok: true });
}

export default function Photos() {
  const { uploads, reference } = useLoaderData<typeof loader>();
  const deleteFetcher = useFetcher<typeof action>();
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const current = uploads.find(upload => upload.id === selected);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    let url: string | null = null;
    async function load() {
      try {
        const response = await fetch(`/app/download/${selected}/preview`, { signal: controller.signal });
        if (!response.ok) throw new Error("Could not retrieve the preview.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPreview(url);
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error(error);
          setError("Could not load the preview. It may have expired.");
        }
      }
    }
    void load();
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [selected]);

  async function downloadOriginal() {
    if (!current) return;
    setDownloading(true);
    setError("");
    try {
      const response = await fetch(`/app/download/${current.id}/original`);
      if (!response.ok) throw new Error("Could not retrieve the original.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `original-${current.id}.${current.originalFormat || "image"}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      console.error(error);
      setError("Could not download the original. It may have expired.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <s-page heading="Customer photos">
      <s-section heading="Find a photo">
        <p>Copy the Print reference from the order line item. Photos and previews expire 30 days after upload, including abandoned uploads.</p>
        <Form method="get">
          <label htmlFor="reference">Print reference</label>{" "}
          <input id="reference" name="reference" defaultValue={reference} />{" "}
          <button type="submit">Search</button>
        </Form>
        <ul>
          {uploads.map(upload => (
            <li key={upload.id}>
              <button type="button" onClick={() => {
                if (selected !== upload.id) { setPreview(null); setError(""); setSelected(upload.id); }
              }}>{upload.id}</button>
              {" "}— variant {upload.variantId}, uploaded {new Date(upload.createdAt).toLocaleString()}
            </li>
          ))}
        </ul>
        {uploads.length === 0 && <p>No matching unexpired photos.</p>}
        {!reference && uploads.length === 50 && <p>Showing the latest 50 uploads. Search by reference to find an older upload.</p>}
      </s-section>
      {current && <s-section heading="Selected photo">
        <p>Reference: {current.id}</p>
        <p>Expires: {new Date(current.expiresAt).toLocaleString()}</p>
        {preview ? <img src={preview} alt="Customer’s placement in the print mask" style={{ maxWidth: "100%", width: 400 }} /> : <p>Loading preview…</p>}
        {preview && <p><a href={preview} download={`preview-${current.id}.jpg`}>Download placement preview</a></p>}
        <p><button type="button" disabled={downloading} onClick={downloadOriginal}>{downloading ? "Downloading…" : "Download original photo"}</button></p>
        <deleteFetcher.Form method="post" onSubmit={event => {
          if (!confirm(`Delete this photo (${current.id}) from storage? This cannot be undone.`)) event.preventDefault();
        }}>
          <input type="hidden" name="id" value={current.id} />
          <button type="submit" disabled={deleteFetcher.state !== "idle"}>
            {deleteFetcher.state === "idle" ? "Delete photo" : "Deleting…"}
          </button>
        </deleteFetcher.Form>
        {deleteFetcher.data?.message && <p role="status">{deleteFetcher.data.message}</p>}
        <details><summary>Placement details</summary><pre style={{ overflow: "auto" }}>{JSON.stringify(current.placement, null, 2)}</pre></details>
        {error && <p role="alert">{error}</p>}
      </s-section>}
    </s-page>
  );
}

export const headers: HeadersFunction = args => boundary.headers(args);
