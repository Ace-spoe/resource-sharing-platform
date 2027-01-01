import { useCallback, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Footer } from "./Footer";
import Header from "./Header";
import Sidebar from "./Sidebar";
import { Banner, ColdStartBanner } from "./ui";

const SIDEBAR_COLLAPSED_KEY = "camparc.sidebarCollapsed";

function readSidebarCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

function saveSidebarCollapsed(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(value));
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}

export interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { user, loading, isVerified } = useAuth();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readSidebarCollapsed()
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement | null>(null);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      saveSidebarCollapsed(next);
      return next;
    });
  }, []);

  const openMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(true);
  }, []);

  const closeMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(false);
  }, []);

  const showVerificationNotice =
    !loading && user && !isVerified && location.pathname !== "/verify-email";

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <ColdStartBanner />
      <Header
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        mobileSidebarOpen={mobileSidebarOpen}
        onOpenMobileSidebar={openMobileSidebar}
        mobileMenuButtonRef={mobileMenuButtonRef}
      />

      {showVerificationNotice ? (
        <div className="border-b border-unverified-border bg-unverified-soft">
          <div className="mx-auto max-w-7xl px-4 py-2.5 sm:px-6">
            <Banner
              tone="warning"
              className="border-0 bg-transparent px-0 py-0"
              action={
                user.isAlumnus ? undefined : (
                  <Link
                    to="/verify-email"
                    className="inline-flex min-h-9 items-center rounded-lg border border-unverified-border bg-surface px-3 py-1.5 text-sm font-medium text-unverified transition-colors hover:bg-canvas whitespace-nowrap"
                  >
                    Verify email
                  </Link>
                )
              }
            >
              {user.isAlumnus ? (
                <span>
                  Your <strong>Alumni Request</strong> is awaiting{" "}
                  <strong>Admin</strong> or <strong>Moderator</strong> approval.
                  You can browse and download public{" "}
                  <strong>Study Resources</strong> in the meantime.
                </span>
              ) : (
                <span>
                  Verify your university email to upload{" "}
                  <strong>Study Resources</strong>, leave{" "}
                  <strong>Resource Ratings</strong>, and submit{" "}
                  <strong>Reports</strong>.
                </span>
              )}
            </Banner>
          </div>
        </div>
      ) : null}

      <div className="mx-auto flex w-full max-w-[1440px] flex-1">
        <Sidebar
          collapsed={sidebarCollapsed}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={closeMobileSidebar}
          mobileTriggerRef={mobileMenuButtonRef}
        />

        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 px-4 py-6 outline-none sm:px-6 sm:py-8 lg:px-8"
        >
          {children}
        </main>
      </div>

      <Footer />
    </div>
  );
}

export default Layout;
