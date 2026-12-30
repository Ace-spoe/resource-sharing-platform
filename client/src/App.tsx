import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import CoursesPage from "./components/CoursesPage";
import Layout from "./components/Layout";
import { AuthProvider } from "./context/AuthContext";
import AdminPage from "./pages/AdminPage";
import AlumniRequestPage from "./pages/AlumniRequestPage";
import CourseArchivePage from "./pages/CourseArchivePage";
import LoginPage from "./pages/LoginPage";
import ModerationPage from "./pages/ModerationPage";
import ResourceDetailPage from "./pages/ResourceDetailPage";
import SearchPage from "./pages/SearchPage";
import SignupPage from "./pages/SignupPage";
import UploadResourcePage from "./pages/UploadResourcePage";
import VerifyEmailPage from "./pages/VerifyEmailPage";

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<Navigate to="/courses" replace />} />
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/courses/:id" element={<CourseArchivePage />} />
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
        </Layout>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
