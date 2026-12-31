export interface BrandMarkProps {
  className?: string;
}

/**
 * CampArc mark: two flat geometric archival sheets forming a quiet arch.
 */
export function BrandMark({ className = "h-6 w-6" }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Back archival sheet */}
      <path
        d="M5 19V7.5C5 5.567 6.567 4 8.5 4H15.5C17.433 4 19 5.567 19 7.5V19H15.5V9.5C15.5 7.567 13.933 6 12 6C10.067 6 8.5 7.567 8.5 9.5V19H5Z"
        fill="currentColor"
        className="text-accent"
      />
      {/* Front archival keystone bar forming the quiet arch floor */}
      <path
        d="M3 20.5H21"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        className="text-ink"
      />
      {/* Inner sheet edge */}
      <path
        d="M10.25 19V11.25C10.25 10.284 11.034 9.5 12 9.5C12.966 9.5 13.75 10.284 13.75 11.25V19"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-accent"
      />
    </svg>
  );
}

export default BrandMark;
