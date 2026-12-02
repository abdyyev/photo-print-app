export function proxyCustomerId(request: Request): string | null {
  const ids = new URL(request.url).searchParams.getAll("logged_in_customer_id");
  if (ids.length !== 1 || !/^[1-9]\d*$/.test(ids[0])) return null;
  return ids[0];
}

export function accountCustomerId(subject: unknown): string | null {
  if (typeof subject !== "string") return null;
  return /^gid:\/\/shopify\/Customer\/([1-9]\d*)$/.exec(subject)?.[1] ?? null;
}
