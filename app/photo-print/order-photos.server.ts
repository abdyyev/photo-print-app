import type { authenticate } from "../shopify.server";
import db from "../db.server";
import { matchOrderLine, referenceFor } from "./order-match";
import type { OrderLine } from "./order-match";

type Admin = Awaited<ReturnType<typeof authenticate.admin>>["admin"];
type OrderPage = {
  id: string;
  name: string;
  createdAt: string;
  customer: { id: string } | null;
  lineItems: {
    nodes: OrderLine[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};
type OrderResult = { data?: { order: OrderPage | null }; errors?: { message: string }[] };

export function orderIdFrom(value: string | null): string {
  const match = /^(?:gid:\/\/shopify\/Order\/)?([1-9]\d{0,19})$/.exec(value ?? "");
  if (!match) throw new Response("Open Photo downloads from a Shopify order.", { status: 400 });
  return `gid://shopify/Order/${match[1]}`;
}

export async function orderPhotos(admin: Admin, shop: string, orderId: string) {
  let after: string | null = null;
  let order: OrderPage | null = null;
  const lines: OrderLine[] = [];
  for (let page = 0; page < 25; page++) {
    const response = await admin.graphql(
      `#graphql
      query PhotoPrintOrder($id: ID!, $after: String) {
        order(id: $id) {
          id name createdAt customer { id }
          lineItems(first: 100, after: $after) {
            nodes { id title quantity variant { id } customAttributes { key value } }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { variables: { id: orderId, after } },
    );
    const body: OrderResult = await response.json();
    if (!response.ok || body.errors?.length || !body.data) {
      console.error("Could not load Shopify order:", body.errors);
      throw new Response("Could not load the order from Shopify. Check app permissions.", { status: 502 });
    }
    if (!body.data.order) throw new Response("Order not found or unavailable.", { status: 404 });
    order = body.data.order;
    lines.push(...order.lineItems.nodes);
    if (!order.lineItems.pageInfo.hasNextPage) break;
    after = order.lineItems.pageInfo.endCursor;
    if (!after || page === 24) throw new Response("This order has too many items to check.", { status: 422 });
  }
  if (!order) throw new Response("Order not found.", { status: 404 });
  const refs = lines.flatMap(line => {
    const { reference } = referenceFor(line);
    return reference ? [reference] : [];
  });
  const uploads = await db.printUpload.findMany({ where: { shop, id: { in: refs } } });
  const now = new Date();
  return {
    id: order.id,
    name: order.name,
    lines: lines.map(line => {
      const { reference } = referenceFor(line);
      const upload = uploads.find(item => item.id === reference) ?? null;
      return {
        line,
        reference,
        upload,
        status: matchOrderLine(line, upload, order.customer?.id ?? null, new Date(order.createdAt), now),
      };
    }),
  };
}
