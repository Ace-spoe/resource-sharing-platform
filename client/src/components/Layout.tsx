import { type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Footer } from "./Footer";
import Header from "./Header";
import { Banner, ColdStartBanner } from "./ui";

export interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const { user, loading, isVerified } = useAuth();
  const location = useLocation();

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
      <Header />

      {showVerificationNotice ? (
        <div className="border-b border-unverified-border bg-unverified-soft">
          <div className="mx-auto max-w-5xl px-4 py-2.5 sm:px-6">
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
                  You can browse and download public <strong>Study Resources</strong>{" "}
                  in the meantime.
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

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 outline-none sm:px-6 sm:py-10"
      >
        {children}
      </main>

      <Footer />
    </div>
  );
}

export default Layout;
