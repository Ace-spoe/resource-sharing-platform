import {
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileImage,
  FileText,
  Presentation,
} from "lucide-react";
import { useState } from "react";
import { apiClient, getApiBaseUrl } from "../api/client";
import type { ApiEnvelope } from "../types/api";
import { formatFileSize } from "../utils/archive";
import { Banner } from "./ui";

export interface PdfViewerProps {
  resourceId: string;
  title: string;
  fileUrl?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  isTakenDown?: boolean;
  initialPage?: number | null;
}

function appendPdfPageHash(url: string, page: number): string {
  const hashIndex = url.indexOf("#");
  const withoutHash = hashIndex === -1 ? url : url.slice(0, hashIndex);
  return `${withoutHash}#page=${page}`;
}

type PreviewKind = "pdf" | "image" | "word" | "powerpoint" | "other";

function isSafeHttpOrRelativeUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return (
    url.startsWith("https://") ||
    url.startsWith("http://") ||
    (url.startsWith("/") && !url.startsWith("//"))
  );
}

function getExtension(value: string | null | undefined): string {
  if (!value) return "";
  const clean = value.split("?")[0]?.split("#")[0] ?? "";
  const dotIndex = clean.lastIndexOf(".");
  if (dotIndex === -1) return "";
  return clean.slice(dotIndex + 1).toLowerCase();
}

function detectPreviewKind(
  mimeType?: string | null,
  fileName?: string | null,
  fileUrl?: string | null
): PreviewKind {
  const mime = (mimeType ?? "").toLowerCase();
  const ext = getExtension(fileName) || getExtension(fileUrl);

  if (mime === "application/pdf" || ext === "pdf") {
    return "pdf";
  }

  if (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    ext === "jpg" ||
    ext === "jpeg" ||
    ext === "png" ||
    ext === "webp"
  ) {
    return "image";
  }

  if (
    mime === "application/msword" ||
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    ext === "doc" ||
    ext === "docx"
  ) {
    return "word";
  }

  if (
    mime === "application/vnd.ms-powerpoint" ||
    mime ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    ext === "ppt" ||
    ext === "pptx"
  ) {
    return "powerpoint";
  }

  return "other";
}

function getFormatLabel(kind: PreviewKind): string {
  switch (kind) {
    case "pdf":
      return "PDF document";
    case "image":
      return "Image scan";
    case "word":
      return "Word document";
    case "powerpoint":
      return "PowerPoint presentation";
    default:
      return "Document";
  }
}

export function PdfViewer({
  resourceId,
  title,
  fileUrl,
  fileName,
  mimeType,
  fileSize,
  isTakenDown = false,
  initialPage,
}: PdfViewerProps) {
  const [showPreview, setShowPreview] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const kind = detectPreviewKind(mimeType, fileName, fileUrl);
  const safeFileUrl = isSafeHttpOrRelativeUrl(fileUrl) ? fileUrl : null;
  const downloadUrl = `${getApiBaseUrl()}/api/resources/${encodeURIComponent(resourceId)}/download`;
  const targetPage =
    kind === "pdf" &&
    typeof initialPage === "number" &&
    Number.isInteger(initialPage) &&
    initialPage >= 1
      ? initialPage
      : null;
  const basePreviewUrl = safeFileUrl ?? downloadUrl;
  const previewUrl =
    targetPage !== null
      ? appendPdfPageHash(basePreviewUrl, targetPage)
      : basePreviewUrl;
  const formattedSize = formatFileSize(fileSize);
  const formatLabel = getFormatLabel(kind);

  const handleAuthenticatedDownload = async () => {
    setDownloadError(null);
    setDownloading(true);
    try {
      const res = await apiClient<
        ApiEnvelope<{ url: string; filename?: string }> | { url: string; filename?: string }
      >(`/resources/${encodeURIComponent(resourceId)}/download?format=json`);
      const payload =
        "data" in res && res.data
          ? res.data
          : (res as { url: string; filename?: string });
      const targetUrl = isSafeHttpOrRelativeUrl(payload?.url)
        ? payload.url
        : safeFileUrl;
      if (!targetUrl) {
        throw new Error("Download URL is unavailable for this file.");
      }
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      if (safeFileUrl) {
        window.open(safeFileUrl, "_blank", "noopener,noreferrer");
      } else {
        setDownloadError(
          err instanceof Error ? err.message : "Could not download this file."
        );
      }
    } finally {
      setDownloading(false);
    }
  };

  const Icon =
    kind === "image"
      ? FileImage
      : kind === "powerpoint"
        ? Presentation
        : FileText;

  const downloadLabel = kind === "pdf" ? "Download PDF" : "Download file";

  if (kind !== "pdf" && kind !== "image") {
    return (
      <section
        aria-label="Document preview"
        className="rounded-xl border border-border bg-surface p-6 sm:p-8"
      >
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-subtle text-ink-secondary">
              <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="font-serif text-lg font-medium text-ink">
                {formatLabel}
              </h2>
              <p className="truncate text-sm text-ink-secondary">
                {fileName || title}
                {formattedSize ? (
                  <span className="ml-2 font-mono text-xs text-ink-muted tabular-nums">
                    {formattedSize}
                  </span>
                ) : null}
              </p>
              <p className="text-xs leading-relaxed text-ink-muted">
                In-browser preview is not available for {formatLabel.toLowerCase()}{" "}
                files. Download the file to open it on your device.
              </p>
            </div>
          </div>

          {isTakenDown ? (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleAuthenticatedDownload()}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              <Download className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              <span>{downloading ? "Downloading..." : downloadLabel}</span>
            </button>
          ) : (
            <a
              href={downloadUrl}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
            >
              <Download className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              <span>{downloadLabel}</span>
            </a>
          )}
        </div>
        {downloadError ? (
          <div className="mt-4">
            <Banner tone="error" role="alert">
              <p>{downloadError}</p>
            </Banner>
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <section
      aria-label="Document preview"
      className="overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="flex flex-col gap-3 border-b border-border bg-subtle/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Icon
            className="h-4 w-4 shrink-0 text-ink-secondary"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink">
              {fileName || formatLabel}
            </p>
            <p className="text-xs text-ink-muted">
              {formatLabel}
              {formattedSize ? (
                <span className="ml-1.5 font-mono tabular-nums">
                  · {formattedSize}
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {targetPage !== null ? (
            <span className="inline-flex items-center rounded-md border border-accent-border bg-accent-soft px-2 py-0.5 font-mono text-xs font-medium text-accent tabular-nums">
              Page {targetPage}
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => setShowPreview((prev) => !prev)}
            aria-expanded={showPreview}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink cursor-pointer"
          >
            {showPreview ? (
              <>
                <EyeOff className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Hide preview</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Load preview</span>
              </>
            )}
          </button>

          {isTakenDown ? (
            <>
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleAuthenticatedDownload()}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-60"
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Open in new tab</span>
              </button>

              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleAuthenticatedDownload()}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>{downloading ? "Downloading..." : downloadLabel}</span>
              </button>
            </>
          ) : (
            <>
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-subtle"
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Open in new tab</span>
              </a>

              <a
                href={downloadUrl}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>{downloadLabel}</span>
              </a>
            </>
          )}
        </div>
      </div>

      {downloadError ? (
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <Banner tone="error" role="alert">
            <p>{downloadError}</p>
          </Banner>
        </div>
      ) : null}

      {showPreview ? (
        kind === "pdf" ? (
          <div className="bg-subtle">
            <iframe
              key={previewUrl}
              title={`Preview of ${title}`}
              src={previewUrl}
              loading="lazy"
              className="block h-[65vh] min-h-[420px] w-full border-0 bg-white sm:h-[74vh]"
            />
            <div className="border-t border-border bg-surface px-4 py-2.5 text-xs text-ink-muted sm:px-5">
              Preview uses your browser's built-in PDF viewer. If it does not
              appear on your device, use{" "}
              {isTakenDown ? (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleAuthenticatedDownload()}
                  className="cursor-pointer font-medium text-accent hover:text-accent-hover hover:underline disabled:opacity-60"
                >
                  {downloadLabel}
                </button>
              ) : (
                <a
                  href={downloadUrl}
                  className="font-medium text-accent hover:text-accent-hover hover:underline"
                >
                  {downloadLabel}
                </a>
              )}
              .
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center bg-subtle p-4 sm:p-6">
            <img
              src={previewUrl}
              alt={title}
              loading="lazy"
              className="max-h-[75vh] w-auto rounded-md border border-border bg-white object-contain"
            />
          </div>
        )
      ) : (
        <div className="px-4 py-8 text-center sm:px-6">
          <p className="text-sm text-ink-secondary">
            Preview is hidden to save mobile data.
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Select <span className="font-medium text-ink">Load preview</span> to
            view it here, or download the file directly.
          </p>
        </div>
      )}
    </section>
  );
}

export default PdfViewer;
