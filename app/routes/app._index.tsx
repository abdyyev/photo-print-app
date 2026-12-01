import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { data, Link, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { inspectMask } from "../photo-print/mask.server";
import { numericVariant, readForm } from "../photo-print/request.server";

type Variant = { id: string; title: string; product: { title: string } };
type ProductResponse = {
  data?: { productVariants?: { nodes: Variant[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } };
  errors?: { message: string }[];
};

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const after = new URL(request.url).searchParams.get("after");
  const response = await admin.graphql(
    `#graphql
      query PhotoPrintVariants($after: String) {
        productVariants(first: 50, after: $after) {
          nodes { id title product { title } }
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
  return { variants: body.data.productVariants, configured: masks.map(mask => mask.variantId), after };
}

export async function action({ request }: ActionFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const form = await readForm(request, 8 * 1024 * 1024);
  const variantId = numericVariant(form.get("variant"));
  const file = form.get("mask");
  if (!(file instanceof File) || file.size < 1 || file.size > 6 * 1024 * 1024) {
    return data({ message: "Choose a PNG mask up to 6 MB.", ok: false }, { status: 400 });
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
  const image = Buffer.from(await file.arrayBuffer());
  let bounds: Awaited<ReturnType<typeof inspectMask>>;
  try {
    bounds = await inspectMask(image);
  } catch (error) {
    console.error("Mask validation failed:", error);
    return data({ message: "Use a PNG with one fully transparent rectangular opening (at least 16 × 16 pixels).", ok: false }, { status: 400 });
  }
  await db.printMask.upsert({
    where: { shop_variantId: { shop: session.shop, variantId } },
    create: { shop: session.shop, variantId, image, ...bounds },
    update: { image, ...bounds },
  });
  return data({ message: "Mask saved for this variant.", ok: true });
}

export default function Masks() {
  const { variants, configured, after } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  return (
    <s-page heading="Photo print masks">
      <s-section heading="Assign a mask to a variant">
        <p>Choose a product variant and upload its PNG mask. The transparent rectangle is the print area. Repeat for each size and orientation.</p>
        <fetcher.Form method="post" encType="multipart/form-data">
          <p>
            <label htmlFor="variant">Product variant</label><br />
            <select id="variant" name="variant" required defaultValue="">
              <option value="" disabled>Choose a variant</option>
              {variants.nodes.map(variant => {
                const id = variant.id.split("/").pop() || "";
                return <option key={variant.id} value={id}>{variant.product.title} — {variant.title}{configured.includes(id) ? " (mask saved)" : ""}</option>;
              })}
            </select>
          </p>
          <p><label htmlFor="mask">Transparent PNG mask</label><br /><input id="mask" name="mask" type="file" accept="image/png" required /></p>
          <button type="submit" disabled={fetcher.state !== "idle"}>{fetcher.state === "idle" ? "Save mask" : "Saving…"}</button>
        </fetcher.Form>
        {fetcher.data?.message && <p role="status">{fetcher.data.message}</p>}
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
