import { PanelLeft, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { type RefObject } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ArchAvatar } from "./ArchAvatar";
import { BrandMark } from "./BrandMark";

export interface HeaderProps {
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  mobileSidebarOpen?: boolean;
  onOpenMobileSidebar?: () => void;
  mobileMenuButtonRef?: RefObject<HTMLButtonElement | null>;
}

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    "inline-flex min-h-9 items-center rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-150 whitespace-nowrap",
    isActive
      ? "bg-subtle text-ink"
      : "text-ink-secondary hover:bg-subtle hover:text-ink",
  ].join(" ");
}

const Header = ({
  sidebarCollapsed = false,
  onToggleSidebar,
  mobileSidebarOpen = false,
  onOpenMobileSidebar,
  mobileMenuButtonRef,
}: HeaderProps) => {
  const { user, loading, isVerified, isModerator, isAdmin, logout } = useAuth();
  const location = useLocation();

  const uploadTarget = isVerified
    ? "/upload"
    : user
      ? "/verify-email"
      : "/login";

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur-xs">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {onOpenMobileSidebar ? (
            <button
              ref={mobileMenuButtonRef}
              type="button"
              onClick={onOpenMobileSidebar}
              aria-expanded={mobileSidebarOpen}
              aria-controls="mobile-sidebar-drawer"
              aria-label={mobileSidebarOpen ? "Close menu" : "Open menu"}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border text-ink transition-colors hover:bg-subtle lg:hidden"
            >
              <PanelLeft className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
            </button>
          ) : null}

          {onToggleSidebar ? (
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-controls="desktop-sidebar"
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              className="hidden h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-border text-ink-secondary transition-colors hover:bg-subtle hover:text-ink lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              )}
            </button>
          ) : null}

          <Link
            to="/courses"
            className="inline-flex shrink-0 items-center gap-2 rounded-lg py-1 text-ink transition-colors hover:text-accent"
          >
            <BrandMark className="h-6 w-6 shrink-0" />
            <span className="font-serif text-lg font-semibold tracking-tight">
              CampArc
            </span>
          </Link>

          <nav
            aria-label="Primary"
            className="ml-2 hidden items-center gap-1 md:flex"
          >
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
              <Link
                to={`/profile/${user.id}`}
                className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-sm font-medium text-ink-secondary transition-colors duration-150 hover:border-border hover:bg-subtle hover:text-ink"
              >
                <ArchAvatar config={user.avatarConfig} size="sm" className="h-6 w-6 rounded-md" />
                <span className="max-w-40 truncate">{user.name ?? user.email}</span>
              </Link>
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

        <div className="flex items-center gap-2 md:hidden">
          {loading ? null : user ? null : (
            <Link
              to="/login"
              className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-ink-secondary transition-colors hover:text-ink whitespace-nowrap"
            >
              Log in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
};

export default Header;
