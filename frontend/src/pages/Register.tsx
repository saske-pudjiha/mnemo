import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "../api";
import { saveToken } from "../auth";
import "./Auth.css";

export default function Register() {
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();

    if (username.trim().length < 3) {
      setError("Логин должен быть не короче 3 символов.");
      return;
    }

    if (password.length < 6) {
      setError("Пароль должен содержать минимум 6 символов.");
      return;
    }

    try {
      setLoading(true);
      setError(null);

      await api.post("/auth/register/", {
        username: username.trim(),
        password,
      });

      const response = await api.post("/auth/login/", {
        username: username.trim(),
        password,
      });

      const accessToken = response.data.access;
      saveToken(accessToken);

      navigate("/diagrams");
    } catch {
      setError("Ошибка регистрации. Возможно логин уже занят.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1 className="auth-title">Регистрация</h1>
        <p className="auth-subtitle">Создай аккаунт для работы с мнемосхемами</p>

        <form className="auth-form" onSubmit={handleRegister}>
          <input
            className="auth-input"
            placeholder="Логин"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={loading}
          />

          <input
            className="auth-input"
            placeholder="Пароль (минимум 6 символов)"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
          />

          {error && <div className="auth-error">{error}</div>}

          <button className="auth-button" type="submit" disabled={loading}>
            {loading ? "Создаём..." : "Зарегистрироваться"}
          </button>
        </form>

        <div className="auth-footer">
          Уже есть аккаунт? <Link to="/login">Войти</Link>
        </div>
      </div>
    </div>
  );
}