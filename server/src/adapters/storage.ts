import crypto from "node:crypto";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";

export const DEFAULT_CLOUDINARY_FOLDER = "camparc-resources";

export interface UploadResult {
  secure_url: string;
  public_id: string;
}

export interface StorageAdapter {
  uploadFile(
    buffer: Buffer,
    originalname: string,
    mimeType?: string
  ): Promise<UploadResult>;
  deleteFile(publicId: string): Promise<void>;
}

export interface CloudinaryStorageConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  folder?: string;
}

export function buildUniquePublicId(originalname: string): string {
  const normalizedBase = path.posix.basename(originalname.replace(/\\/g, "/"));
  const rawExt = path.posix.extname(normalizedBase);
  const rawName = normalizedBase.slice(0, normalizedBase.length - rawExt.length);

  const sanitizedExt = rawExt.toLowerCase().replace(/[^a-z0-9.]/g, "");
  const sanitizedBaseName =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[-_]+|[-_]+$/g, "")
      .slice(0, 60) || "file";

  return `${crypto.randomUUID()}-${sanitizedBaseName}${sanitizedExt}`;
}

export function createCloudinaryStorage(
  config: CloudinaryStorageConfig
): StorageAdapter {
  const folder = config.folder ?? DEFAULT_CLOUDINARY_FOLDER;

  cloudinary.config({
    cloud_name: config.cloudName,
    api_key: config.apiKey,
    api_secret: config.apiSecret,
  });

  return {
    uploadFile(
      buffer: Buffer,
      originalname: string
    ): Promise<UploadResult> {
      const publicId = buildUniquePublicId(originalname);

      return new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: "raw",
            folder,
            public_id: publicId,
          },
          (error, result) => {
            if (error) {
              return reject(error);
            }
            if (!result) {
              return reject(new Error("Cloudinary upload returned no result"));
            }
            resolve({
              secure_url: result.secure_url,
              public_id: result.public_id,
            });
          }
        );

        uploadStream.end(buffer);
      });
    },

    async deleteFile(publicId: string): Promise<void> {
      if (!publicId) return;
      await cloudinary.uploader.destroy(publicId, { resource_type: "raw" });
    },
  };
}
