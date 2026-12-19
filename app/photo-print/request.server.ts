export async function readForm(request: Request, maxBytes: number): Promise<FormData> {
  const contentType = request.headers.get("content-type");
  if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) {
    throw new Response("Expected a multipart form.", { status: 400 });
  }
  const declared = request.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) {
    throw new Response("The uploaded files are too large.", { status: 413 });
  }
  if (!request.body) throw new Response("Missing request body.", { status: 400 });
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let chunk = await reader.read();
  while (!chunk.done) {
    const value = chunk.value;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Response("The uploaded files are too large.", { status: 413 });
    }
    chunks.push(value);
    chunk = await reader.read();
  }
  const bytes = Buffer.concat(chunks);
  const formRequest = new Request(request.url, {
    method: "POST",
    headers: { "content-type": contentType },
    body: new Uint8Array(bytes),
  });
  return formRequest.formData();
}

export function numericVariant(value: FormDataEntryValue | string | null): string {
  if (typeof value !== "string" || !/^[1-9]\d{0,19}$/.test(value)) {
    throw new Response("Invalid product variant.", { status: 400 });
  }
  return value;
}

export function optionsFromJson(value: string | null): { name: string; value: string }[] | null {
  if (!value) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { return null; }
  if (!Array.isArray(parsed)) return null;
  const options: { name: string; value: string }[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") return null;
    const record = item as Record<string, unknown>;
    if (typeof record.n !== "string" || typeof record.v !== "string") return null;
    options.push({ name: record.n, value: record.v });
  }
  return options;
}
