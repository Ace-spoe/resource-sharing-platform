import type { AiAdapter } from "../adapters/ai";
import { env } from "../config/env";

export const MIN_TEXT_CHARS_FOR_NATIVE_PAGE = 40;
export const MAX_OCR_PDF_BYTES = 12 * 1024 * 1024;

export interface ExtractedPage {
  pageNo: number;
  text: string;
  extractionMethod: "text" | "ocr";
  ocrConfidence: number | null;
  needsReview: boolean;
}

export type PdfTextExtractor = (buffer: Buffer) => Promise<string[]>;

export interface ExtractPagesInput {
  buffer: Buffer;
  mimeType: string | null;
  originalFilename?: string | null;
  ai: AiAdapter;
  ocrConfidenceThreshold?: number;
  pdfTextExtractor?: PdfTextExtractor;
}

interface UnpdfModule {
  extractText: (
    source: Uint8Array,
    options?: { mergePages?: false }
  ) => Promise<{ totalPages: number; text: string[] }>;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const SUPPORTED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

// Use native ESM dynamic import even when TypeScript compiles with module: "CommonJS",
// because unpdf v3 is an ESM-only package.
const dynamicImport = new Function(
  "specifier",
  "return import(specifier)"
) as <T>(specifier: string) => Promise<T>;

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .trim();
}

function clampThreshold(value: number | undefined): number {
  const candidate = value ?? env.aiOcrConfidenceThreshold;
  if (!Number.isFinite(candidate)) return 0.7;
  return Math.max(0, Math.min(1, candidate));
}

function getFileExtension(filename: string | null | undefined): string {
  if (!filename) return "";
  const trimmed = filename.trim().toLowerCase();
  const dotIdx = trimmed.lastIndexOf(".");
  return dotIdx === -1 ? "" : trimmed.slice(dotIdx);
}

function isPdfFile(
  mimeType: string | null,
  originalFilename?: string | null
): boolean {
  const mime = mimeType?.trim().toLowerCase() ?? "";
  if (mime === "application/pdf") return true;
  return getFileExtension(originalFilename) === ".pdf";
}

function resolveImageMimeType(
  mimeType: string | null,
  originalFilename?: string | null
): string | null {
  const mime = mimeType?.trim().toLowerCase() ?? "";
  if (SUPPORTED_IMAGE_MIMES.has(mime)) return mime;
  const ext = getFileExtension(originalFilename);
  return IMAGE_MIME_BY_EXT[ext] ?? null;
}

function buildOcrPage(
  pageNo: number,
  text: string,
  confidence: number | null,
  threshold: number
): ExtractedPage {
  const normalizedConfidence =
    typeof confidence === "number" && Number.isFinite(confidence)
      ? Math.max(0, Math.min(1, confidence))
      : null;

  return {
    pageNo,
    text: normalizeExtractedText(text),
    extractionMethod: "ocr",
    ocrConfidence: normalizedConfidence,
    needsReview:
      normalizedConfidence === null || normalizedConfidence < threshold,
  };
}

/**
 * Pure-JS PDF page-by-page text extractor powered by unpdf v3.
 * Copies into a fresh Uint8Array so caller buffers remain intact for OCR fallback.
 */
export async function defaultUnpdfExtractor(buffer: Buffer): Promise<string[]> {
  if (buffer.byteLength === 0) return [];
  const { extractText } = await dynamicImport<UnpdfModule>("unpdf");
  const bytes = new Uint8Array(buffer);
  const result = await extractText(bytes, { mergePages: false });
  if (!Array.isArray(result.text)) return [];
  return result.text.map((page) =>
    typeof page === "string" ? normalizeExtractedText(page) : ""
  );
}

async function runSinglePageOcrFallback(
  buffer: Buffer,
  mimeType: string,
  pageNo: number,
  ai: AiAdapter,
  threshold: number,
  fallbackText = ""
): Promise<ExtractedPage> {
  if (buffer.byteLength > MAX_OCR_PDF_BYTES) {
    return buildOcrPage(pageNo, fallbackText, 0, threshold);
  }
  try {
    const ocr = await ai.extractTextFromImage({ buffer, mimeType, pageNo });
    const text = normalizeExtractedText(ocr.text) || fallbackText;
    return buildOcrPage(pageNo, text, ocr.confidence, threshold);
  } catch {
    return buildOcrPage(pageNo, fallbackText, 0, threshold);
  }
}

/**
 * Extracts page-level text from PDFs and images, falling back to AI OCR only
 * for scanned/low-text pages when the AI adapter is available.
 * Unsupported formats return [] gracefully without crashing ingestion.
 */
export async function extractPagesFromFile(
  input: ExtractPagesInput
): Promise<ExtractedPage[]> {
  const threshold = clampThreshold(input.ocrConfidenceThreshold);
  const { buffer, mimeType, originalFilename, ai } = input;

  if (isPdfFile(mimeType, originalFilename)) {
    const extractor = input.pdfTextExtractor ?? defaultUnpdfExtractor;
    let rawPages: string[] | null = null;

    try {
      rawPages = await extractor(buffer);
    } catch {
      rawPages = null;
    }

    if (!rawPages || rawPages.length === 0) {
      if (!ai.isAvailable()) {
        return [];
      }
      const fallback = await runSinglePageOcrFallback(
        buffer,
        "application/pdf",
        1,
        ai,
        threshold
      );
      return [fallback];
    }

    const pages: ExtractedPage[] = new Array(rawPages.length);
    const lowTextPages: Array<{ pageNo: number; cleaned: string }> = [];

    for (let i = 0; i < rawPages.length; i += 1) {
      const pageNo = i + 1;
      const cleaned = normalizeExtractedText(rawPages[i] ?? "");

      if (cleaned.length >= MIN_TEXT_CHARS_FOR_NATIVE_PAGE) {
        pages[i] = {
          pageNo,
          text: cleaned,
          extractionMethod: "text",
          ocrConfidence: null,
          needsReview: false,
        };
      } else {
        lowTextPages.push({ pageNo, cleaned });
      }
    }

    if (lowTextPages.length > 0) {
      if (!ai.isAvailable()) {
        for (const lowPage of lowTextPages) {
          pages[lowPage.pageNo - 1] = {
            pageNo: lowPage.pageNo,
            text: lowPage.cleaned,
            extractionMethod: "text",
            ocrConfidence: null,
            needsReview: true,
          };
        }
      } else if (
        lowTextPages.length > 1 &&
        typeof ai.extractPagesFromPdf === "function"
      ) {
        // One structured per-page Gemini OCR call for all low-text pages (still 1 HTTP call, RAM-safe).
        const requestedPageNos = lowTextPages.map((p) => p.pageNo);
        if (buffer.byteLength > MAX_OCR_PDF_BYTES) {
          for (const lowPage of lowTextPages) {
            pages[lowPage.pageNo - 1] = buildOcrPage(
              lowPage.pageNo,
              lowPage.cleaned,
              0,
              threshold
            );
          }
        } else {
          try {
            const batchResults = await ai.extractPagesFromPdf({
              buffer,
              mimeType: "application/pdf",
              pageNumbers: requestedPageNos,
            });
            const byPage = new Map(
              batchResults.map((entry) => [entry.pageNo, entry])
            );
            for (const lowPage of lowTextPages) {
              const matched = byPage.get(lowPage.pageNo);
              if (matched) {
                const text =
                  normalizeExtractedText(matched.text) || lowPage.cleaned;
                pages[lowPage.pageNo - 1] = buildOcrPage(
                  lowPage.pageNo,
                  text,
                  matched.confidence,
                  threshold
                );
              } else {
                pages[lowPage.pageNo - 1] = buildOcrPage(
                  lowPage.pageNo,
                  lowPage.cleaned,
                  0,
                  threshold
                );
              }
            }
          } catch {
            for (const lowPage of lowTextPages) {
              pages[lowPage.pageNo - 1] = buildOcrPage(
                lowPage.pageNo,
                lowPage.cleaned,
                0,
                threshold
              );
            }
          }
        }
      } else {
        // Fallback for adapters without structured per-page PDF OCR: send the PDF buffer at most once.
        const firstLowPage = lowTextPages[0];
        const ocrResult = await runSinglePageOcrFallback(
          buffer,
          "application/pdf",
          firstLowPage.pageNo,
          ai,
          threshold,
          firstLowPage.cleaned
        );
        const isMultiPageOcrFallback = lowTextPages.length > 1;

        pages[firstLowPage.pageNo - 1] = {
          ...ocrResult,
          needsReview: isMultiPageOcrFallback ? true : ocrResult.needsReview,
        };

        for (let i = 1; i < lowTextPages.length; i += 1) {
          const lowPage = lowTextPages[i];
          pages[lowPage.pageNo - 1] = {
            pageNo: lowPage.pageNo,
            text: lowPage.cleaned,
            extractionMethod: "ocr",
            ocrConfidence: ocrResult.ocrConfidence,
            needsReview: true,
          };
        }
      }
    }

    return pages;
  }

  const imageMime = resolveImageMimeType(mimeType, originalFilename);
  if (imageMime) {
    if (!ai.isAvailable()) {
      return [
        {
          pageNo: 1,
          text: "",
          extractionMethod: "ocr",
          ocrConfidence: 0,
          needsReview: true,
        },
      ];
    }

    const ocrPage = await runSinglePageOcrFallback(
      buffer,
      imageMime,
      1,
      ai,
      threshold
    );
    return [ocrPage];
  }

  // Unsupported formats (e.g., DOC/PPTX without pure-JS parser) degrade gracefully.
  return [];
}
