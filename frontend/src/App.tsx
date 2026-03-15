import { Routes, Route, Navigate } from "react-router-dom";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Diagrams from "./pages/Diagrams";
import Editor from "./pages/Editor";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" />} />

      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/diagrams" element={<Diagrams />} />

      <Route path="/editor/:id" element={<Editor />} />
    </Routes>
  );
}
