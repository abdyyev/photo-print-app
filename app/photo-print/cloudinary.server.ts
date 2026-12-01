import { v2 as cloudinary } from "cloudinary";
import type { UploadApiResponse } from "cloudinary";

function configuredCloudinary() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.");
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  return cloudinary;
}

export async function uploadPrivate(id: string, data: Buffer): Promise<UploadApiResponse> {
  const service = configuredCloudinary();
  return new Promise((resolve, reject) => {
    const stream = service.uploader.upload_stream(
      { public_id: id, type: "authenticated", resource_type: "image", overwrite: false },
      (error, result) => {
        if (error) reject(error);
        else if (!result) reject(new Error("Cloudinary returned no upload result."));
        else resolve(result);
      },
    );
    stream.on("error", reject);
    stream.end(data);
  });
}

export async function deletePrivate(id: string) {
  const result = await configuredCloudinary().uploader.destroy(id, {
    type: "authenticated",
    resource_type: "image",
    invalidate: true,
  });
  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error(`Cloudinary deletion failed: ${result.result}`);
  }
}

export function privateDownloadUrl(id: string, format: string): string {
  return configuredCloudinary().utils.private_download_url(id, format, {
    type: "authenticated",
    resource_type: "image",
    expires_at: Math.floor(Date.now() / 1000) + 60,
    attachment: false,
  });
}
