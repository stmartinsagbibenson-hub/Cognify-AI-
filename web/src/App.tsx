import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { TutorProvider } from "./context/TutorContext";
import { StudyLayout } from "./layouts/StudyLayout";

export function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <TutorProvider>
          <BrowserRouter>
            <Routes>
              <Route path="*" element={<StudyLayout />} />
            </Routes>
          </BrowserRouter>
        </TutorProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}
