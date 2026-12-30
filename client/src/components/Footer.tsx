import { Link } from "react-router-dom";
import { BrandMark } from "./BrandMark";

export function Footer() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-8 text-sm text-ink-secondary sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-start gap-2.5">
          <BrandMark className="mt-0.5 h-5 w-5 shrink-0" />
          <p className="max-w-md leading-relaxed">
            <span className="font-medium text-ink">CampArc</span> is a permanent,
            searchable archive for university past exams and study notes.
          </p>
        </div>

        <nav aria-label="Footer" className="flex flex-wrap items-center gap-5">
          <Link
            to="/courses"
            className="transition-colors hover:text-ink"
          >
            Archive
          </Link>
          <Link
            to="/search"
            className="transition-colors hover:text-ink"
          >
            Search
          </Link>
          <Link
            to="/alumni"
            className="font-medium text-accent transition-colors hover:text-accent-hover"
          >
            Alumni access
          </Link>
        </nav>
      </div>
    </footer>
  );
}

export default Footer;
