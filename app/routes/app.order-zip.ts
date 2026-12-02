import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { orderIdFrom, orderPhotos } from "../photo-print/order-photos.server";
import { orderZip } from "../photo-print/order-zip.server";
import { readForm } from "../photo-print/request.server";

export async function action({ request }: ActionFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const form = await readForm(request, 8 * 1024);
  const orderId = orderIdFrom(typeof form.get("order") === "string" ? String(form.get("order")) : null);
  const lineId = form.get("line");
  if (typeof lineId !== "string" || !/^gid:\/\/shopify\/LineItem\/[1-9]\d{0,19}$/.test(lineId)) {
    throw new Response("Invalid order item.", { status: 400 });
  }
  const order = await orderPhotos(admin, session.shop, orderId);
  const item = order.lines.find(entry => entry.line.id === lineId);
  if (!item || !item.reference || !item.upload || !["matched", "unverified"].includes(item.status)) {
    throw new Response("This photo is unavailable or does not match the order.", { status: 403 });
  }
  if (item.status === "unverified" && form.get("confirm") !== "yes") {
    throw new Response("Confirm that you will manually review this unverified photo.", { status: 403 });
  }
  return orderZip(item.upload, item.reference);
}
