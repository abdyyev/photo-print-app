import { useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { orderIdFrom, orderPhotos } from "../photo-print/order-photos.server";
import type { MatchStatus } from "../photo-print/order-match";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const id = orderIdFrom(new URL(request.url).searchParams.get("id"));
  const order = await orderPhotos(admin, session.shop, id);
  return {
    id: order.id,
    name: order.name,
    lines: order.lines.map(({ line, reference, status }) => ({
      id: line.id, title: line.title, quantity: line.quantity, reference, status,
    })),
  };
}

const descriptions: Record<MatchStatus, string> = {
  missing: "No print reference on this item.",
  invalid: "Invalid or duplicate print reference. Review this item manually.",
  unavailable: "Photo not found, unfinished, or expired.",
  mismatch: "Customer or variant does not match. Download blocked; review this item manually.",
  unverified: "Unverified: we cannot confirm this photo belongs to this order. Check it manually before printing.",
  matched: "Customer and variant match. This does not prove the photo belongs to this order; check before printing.",
};

export default function OrderPhotos() {
  const order = useLoaderData<typeof loader>();
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function download(lineId: string, reference: string, unverified: boolean) {
    setDownloading(lineId);
    setError("");
    try {
      const body = new FormData();
      body.set("order", order.id);
      body.set("line", lineId);
      if (unverified && confirmed[lineId]) body.set("confirm", "yes");
      const response = await fetch("/app/order-zip", { method: "POST", body });
      if (!response.ok) throw new Error(await response.text() || "Could not download the photos.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `photos-${reference}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      console.error("Order photo download failed:", error);
      setError(error instanceof Error ? error.message : "Could not download the photos.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <s-page heading={`Photo downloads for ${order.name}`}>
      <s-section heading="Order items">
        <p>Each ZIP contains the original photo and its placement preview. Photos expire 30 days after upload.</p>
        {order.lines.length === 0 && <p>This order has no items.</p>}
        {order.lines.map(line => (
          <div key={line.id}>
            <h3>{line.title} (quantity {line.quantity})</h3>
            {line.reference && <p>Print reference: {line.reference}</p>}
            <p>{descriptions[line.status]}</p>
            {line.status === "unverified" && <p>
              <label>
                <input type="checkbox" checked={!!confirmed[line.id]}
                  onChange={event => setConfirmed({ ...confirmed, [line.id]: event.currentTarget.checked })} />
                {" "}I understand this photo is unverified and needs manual review.
              </label>
            </p>}
            {(line.status === "matched" || line.status === "unverified") && line.reference &&
              <p><button type="button" disabled={!!downloading || (line.status === "unverified" && !confirmed[line.id])}
                onClick={() => void download(line.id, line.reference!, line.status === "unverified")}>
                {downloading === line.id ? "Downloading…" : "Download original and placement ZIP"}
              </button></p>}
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = args => boundary.headers(args);
