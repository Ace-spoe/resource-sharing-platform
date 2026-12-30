import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { BrandMark } from "./BrandMark";

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    "inline-flex items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150 whitespace-nowrap",
    isActive
      ? "bg-subtle text-ink"
      : "text-ink-secondary hover:bg-subtle hover:text-ink",
  ].join(" ");
}

function mobileNavLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    "flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150",
    isActive
      ? "bg-subtle text-ink"
      : "text-ink-secondary hover:bg-subtle hover:text-ink",
  ].join(" ");
}

const Header = () => {
  const { user, loading, isVerified, isModerator, isAdmin, logout } = useAuth();
  const location = useLocation();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const menuOpen = openPath === location.pathname;

  const closeMenu = () => setOpenPath(null);
  const toggleMenu = () =>
    setOpenPath((prev) => (prev === location.pathname ? null : location.pathname));

  // Close mobile menu on Escape
  useEffect(() => {
    if (!menuOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenPath(null);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const uploadTarget = isVerified
    ? "/upload"
    : user
      ? "/verify-email"
      : "/login";

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur-xs">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6 min-w-0">
          <Link
            to="/courses"
            className="inline-flex items-center gap-2.5 rounded-lg py-1 text-ink transition-colors hover:text-accent shrink-0"
          >
            <BrandMark className="h-6 w-6 shrink-0" />
            <span className="font-serif text-lg font-semibold tracking-tight">
              CampArc
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            <NavLink to="/courses" className={navLinkClass}>
              Archive
            </NavLink>
            <NavLink to="/search" className={navLinkClass}>
              Search
            </NavLink>
            <Link
              to={uploadTarget}
              className={navLinkClass({
                isActive: location.pathname === "/upload",
              })}
              aria-current={
                location.pathname === "/upload" ? "page" : undefined
              }
            >
              Upload
            </Link>
            {isModerator ? (
              <NavLink to="/moderation" className={navLinkClass}>
                Moderation
              </NavLink>
            ) : null}
            {isAdmin ? (
              <NavLink to="/admin" className={navLinkClass}>
                Admin
              </NavLink>
            ) : null}
          </nav>
        </div>

        <div className="hidden items-center gap-3 md:flex">
          {loading ? null : user ? (
            <>
              <span className="max-w-44 truncate text-sm text-ink-secondary">
                {user.name ?? user.email}
              </span>
              <button
                type="button"
                onClick={logout}
                className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-sm font-medium text-ink transition-colors duration-150 hover:bg-subtle whitespace-nowrap"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex min-h-9 items-center rounded-lg px-3 py-1.5 text-sm font-medium text-ink-secondary transition-colors duration-150 hover:text-ink whitespace-nowrap"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="inline-flex min-h-9 items-center rounded-lg bg-accent px-3.5 py-1.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-accent-hover whitespace-nowrap"
              >
                Sign up
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={toggleMenu}
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-border text-ink transition-colors hover:bg-subtle md:hidden"
        >
          {menuOpen ? (
            <X className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
          )}
        </button>
      </div>

      {menuOpen ? (
        <div
          id="mobile-navigation"
          className="border-t border-border bg-surface px-4 pb-4 pt-2 md:hidden"
        >
          <nav aria-label="Mobile" className="flex flex-col gap-1">
            <NavLink to="/courses" className={mobileNavLinkClass}>
              Archive
            </NavLink>
            <NavLink to="/search" className={mobileNavLinkClass}>
              Search
            </NavLink>
            <Link
              to={uploadTarget}
              className={mobileNavLinkClass({
                isActive: location.pathname === "/upload",
              })}
              aria-current={
                location.pathname === "/upload" ? "page" : undefined
              }
            >
              Upload
            </Link>
            {isModerator ? (
              <NavLink to="/moderation" className={mobileNavLinkClass}>
                Moderation
              </NavLink>
            ) : null}
            {isAdmin ? (
              <NavLink to="/admin" className={mobileNavLinkClass}>
                Admin
              </NavLink>
            ) : null}
          </nav>

          <div className="mt-3 border-t border-border pt-3">
            {loading ? null : user ? (
              <div className="flex flex-col gap-2">
                <p className="truncate px-3 text-sm text-ink-secondary">
                  Signed in as {user.name ?? user.email}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    logout();
                  }}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                >
                  Log out
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Link
                  to="/login"
                  className="flex min-h-11 items-center justify-center rounded-lg border border-border-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-subtle"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover"
                >
                  Sign up
                </Link>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
};

export default Header;
