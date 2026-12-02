import { PassThrough, Readable, pipeline } from "node:stream";
import { ZipFile } from "yazl";
import { privateDownloadUrl } from "./cloudinary.server";

type Asset = { originalId: string; originalFormat: string | null; previewId: string; previewFormat: string | null };

async function* readBody(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

export async function orderZip(upload: Asset, reference: string): Promise<Response> {
  const { originalFormat, previewFormat } = upload;
  if (!originalFormat || !previewFormat ||
      !/^[a-z0-9]+$/.test(originalFormat) || !/^[a-z0-9]+$/.test(previewFormat)) {
    throw new Response("Photo format is unavailable.", { status: 500 });
  }
  const [originalResult, previewResult] = await Promise.allSettled([
    fetch(privateDownloadUrl(upload.originalId, originalFormat)),
    fetch(privateDownloadUrl(upload.previewId, previewFormat)),
  ]);
  if (originalResult.status === "rejected" || previewResult.status === "rejected") {
    await Promise.all([originalResult, previewResult].map(
      result => result.status === "fulfilled" ? result.value.body?.cancel() : undefined,
    ));
    console.error("Cloudinary ZIP download connection failed.");
    throw new Response("Could not retrieve both photos. Please try again.", { status: 502 });
  }
  const original = originalResult.value;
  const preview = previewResult.value;
  if (!original.ok || !original.body || !preview.ok || !preview.body) {
    await Promise.all([original.body?.cancel(), preview.body?.cancel()]);
    console.error("Cloudinary ZIP download failed:", original.status, preview.status);
    throw new Response("Could not retrieve both photos. Please try again.", { status: 502 });
  }

  const zip = new ZipFile();
  const streams = [Readable.from(readBody(original.body)), Readable.from(readBody(preview.body))];
  const output = new PassThrough();
  for (const stream of streams) stream.on("error", error => output.destroy(error));
  output.on("close", () => {
    for (const stream of streams) stream.destroy();
  });
  pipeline(zip.outputStream, output, error => {
    if (error) console.error("Photo ZIP streaming failed:", error);
  });
  zip.addReadStream(streams[0], `original-${reference}.${originalFormat}`, { compress: false });
  zip.addReadStream(streams[1], `placement-${reference}.${previewFormat}`, { compress: false });
  zip.end();
  return new Response(Readable.toWeb(output) as ReadableStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="photos-${reference}.zip"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
