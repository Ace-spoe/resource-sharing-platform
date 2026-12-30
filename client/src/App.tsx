import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import CoursesPage from "./components/CoursesPage";
import Layout from "./components/Layout";
import { AuthProvider } from "./context/AuthContext";
import AlumniRequestPage from "./pages/AlumniRequestPage";
import LoginPage from "./pages/LoginPage";
import SignupPage from "./pages/SignupPage";
import VerifyEmailPage from "./pages/VerifyEmailPage";

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<Navigate to="/courses" replace />} />
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/alumni" element={<AlumniRequestPage />} />
            {/* Wave 4 routes wired in subsequent tickets:
                #8: /courses/:id, /search
                #9: /resources/:id, /upload
                #10: /moderation, /admin */}
            <Route path="*" element={<Navigate to="/courses" replace />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
