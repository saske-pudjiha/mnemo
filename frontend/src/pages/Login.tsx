import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "../api";
import { saveToken } from "../auth";

export default function Login() {
    // useNavigate позволяет программно переходить на другую страницу
    const navigate = useNavigate();

    // Состояния для хранения логина и пароля
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");

    // Состояние для ошибки
    const [error, setError] = useState<string | null>(null);

    // Состояние загрузки (чтобы кнопка блокировалась во время запроса)
    const [loading, setLoading] = useState(false);

    async function handleLogin() {
        try {
            setLoading(true);
            setError(null);

            // Отправляем POST запрос на Django
            const response = await api.post("/auth/login/", {
                username: username,
                password: password,
            });

            // Берем access токен из ответа
            const accessToken = response.data.access;

            // Сохраняем токен в localStorage
            saveToken(accessToken);

            // Переходим на страницу схем
            navigate("/diagrams");
        } catch {
            setError("Ошибка входа. Проверь логин и пароль.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div style={{ padding: 30, maxWidth: 400 }}>
            <h2>Вход</h2>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <input
                    placeholder="Логин"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                />

                <input
                    placeholder="Пароль"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                />

                <button onClick={handleLogin} disabled={loading}>
                    {loading ? "Входим..." : "Войти"}
                </button>

                {error && <div style={{ color: "red" }}>{error}</div>}

                <div>
                    Нет аккаунта? <Link to="/register">Регистрация</Link>
                </div>
            </div>
        </div>
    );
}
