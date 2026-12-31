import type { HighlightSegment } from "../types/api";

export interface HighlightTextProps {
  segments?: HighlightSegment[];
  fallback?: string;
}

/**
 * Safely renders highlighted search snippets using React text nodes only.
 * Never uses dangerouslySetInnerHTML so untrusted OCR/document text is escaped.
 */
export function HighlightText({ segments, fallback = "" }: HighlightTextProps) {
  if (!segments || segments.length === 0) {
    return <span>{fallback}</span>;
  }

  return (
    <>
      {segments.map((seg, index) =>
        seg.match ? (
          <mark
            key={index}
            className="rounded bg-accent-soft px-0.5 font-medium text-ink"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={index}>{seg.text}</span>
        )
      )}
    </>
  );
}

export default HighlightText;
