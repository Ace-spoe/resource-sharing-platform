import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import CoursesPage from "./components/CoursesPage";
import Layout from "./components/Layout";
import { Spinner } from "./components/ui";
import { AuthProvider } from "./context/AuthContext";
import LoginPage from "./pages/LoginPage";
import SignupPage from "./pages/SignupPage";

const AdminPage = lazy(() => import("./pages/AdminPage"));
const AlumniRequestPage = lazy(() => import("./pages/AlumniRequestPage"));
const CourseArchivePage = lazy(() => import("./pages/CourseArchivePage"));
const CoursePostDetailPage = lazy(() => import("./pages/CoursePostDetailPage"));
const ModerationPage = lazy(() => import("./pages/ModerationPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const ProfileSettingsPage = lazy(() => import("./pages/ProfileSettingsPage"));
const ResourceDetailPage = lazy(() => import("./pages/ResourceDetailPage"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
const UploadResourcePage = lazy(() => import("./pages/UploadResourcePage"));
const VerifyEmailPage = lazy(() => import("./pages/VerifyEmailPage"));

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Layout>
          <Suspense
            fallback={
              <div className="flex min-h-[40vh] items-center justify-center py-12">
                <Spinner label="Loading page..." />
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<Navigate to="/courses" replace />} />
              <Route path="/courses" element={<CoursesPage />} />
              <Route path="/courses/:id" element={<CourseArchivePage />} />
              <Route path="/posts/:id" element={<CoursePostDetailPage />} />
              <Route path="/profile/:id" element={<ProfilePage />} />
              <Route path="/settings/profile" element={<ProfileSettingsPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/resources/:id" element={<ResourceDetailPage />} />
              <Route path="/upload" element={<UploadResourcePage />} />
              <Route path="/moderation" element={<ModerationPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/alumni" element={<AlumniRequestPage />} />
              <Route path="*" element={<Navigate to="/courses" replace />} />
            </Routes>
          </Suspense>
        </Layout>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
