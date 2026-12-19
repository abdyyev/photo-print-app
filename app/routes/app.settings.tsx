import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { data, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { loadFormatDimensions } from "../photo-print/shop-settings.server";

function segment(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const dimensions = await loadFormatDimensions(db, session.shop);
  return { dimensions };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const raw = String(form.get("dimensions") || "");
  const dimensions = raw
    .split(/[\n,]+/)
    .map(item => item.trim())
    .filter(Boolean);
  await db.shopSetting.upsert({
    where: { shop: session.shop },
    create: { shop: session.shop, formatDimensions: dimensions },
    update: { formatDimensions: dimensions },
  });
  return data({ message: "Saved." });
}

export default function Settings() {
  const { dimensions } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const template = [
    "<material>",
    "<size>",
    ...dimensions.map(name => `[-${segment(name)}]`),
    "<orientation>",
    "-mask.png",
  ].join("-");

  return (
    <s-page heading="Settings">
      <s-section heading="Format dimensions">
        <p>
          The format key is built from <strong>Material</strong>, <strong>Size</strong>,
          then each option name listed below in order, then <strong>Orientation</strong>.
          Add one option name per line. Values named <em>Standard</em>, <em>None</em>, or
          left blank are omitted from the key.
        </p>
        <fetcher.Form method="post">
          <p>
            <label htmlFor="dimensions">Extra option names (one per line)</label><br />
            <textarea id="dimensions" name="dimensions" rows={6} defaultValue={dimensions.join("\n")} />
          </p>
          <button type="submit" disabled={fetcher.state !== "idle"}>
            {fetcher.state === "idle" ? "Save" : "Saving…"}
          </button>
        </fetcher.Form>
        {fetcher.data?.message && <p role="status">{fetcher.data.message}</p>}
      </s-section>
      <s-section heading="Resulting file name">
        <p>Name your mask files like this (the key is the same string without <code>-mask.png</code>):</p>
        <pre style={{ overflow: "auto", background: "#f5f7f8", padding: "12px" }}>{template}</pre>
        <p>
          Example with <code>Border style</code> and <code>Watermark</code> configured, for a
          Luster 260gsm 13x19 landscape product:
        </p>
        <pre style={{ overflow: "auto", background: "#f5f7f8", padding: "12px" }}>
          luster-260gsm-13x19-border-5mm-yes-L-mask.png
        </pre>
        <p>Each option value is lowercased and spaces become hyphens, e.g. <code>Dashed grid</code> → <code>dashed-grid</code>.</p>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = args => boundary.headers(args);
