const url = process.env.CLEANUP_URL;
const secret = process.env.CLEANUP_SECRET;
if (!url || !secret || !url.startsWith("https://")) {
  throw new Error("Set CLEANUP_URL to the HTTPS app URL and provide CLEANUP_SECRET.");
}
let more = true;
let total = 0;
let attempts = 0;
const maxAttempts = 24;
while (more && attempts < maxAttempts) {
  attempts++;
  let response;
  try {
    response = await fetch(new URL("/internal/cleanup", url), {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(300_000),
    });
  } catch (error) {
    throw new Error(`Cleanup request failed on attempt ${attempts}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) throw new Error(`Cleanup failed with HTTP ${response.status} on attempt ${attempts}.`);
  const result = await response.json();
  if (typeof result.deleted !== "number" || typeof result.more !== "boolean" || result.failed !== 0) {
    throw new Error("Cleanup returned an invalid result.");
  }
  total += result.deleted;
  more = result.more;
}
console.log(`Deleted ${total} expired photo records.`);
