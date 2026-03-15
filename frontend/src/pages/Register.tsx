import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { api } from "../api";
import { saveToken } from "../auth";

export default function Register() {
    // нужно чтобы после регистрации перейти на /diagrams
    const navigate = useNavigate();

    // тут храним то, что пользователь вводит в поля
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");

    // ошибка для вывода на экран
    const [error, setError] = useState<string | null>(null);

    // чтобы кнопка блокировалась во время запросов
    const [loading, setLoading] = useState(false);

    async function handleRegister() {
        try {
            setLoading(true);
            setError(null);

            // 1) Регистрируем пользователя
            await api.post("/auth/register/", {
                username: username,
                password: password,
            });

            // 2) Сразу логинимся теми же данными
            const response = await api.post("/auth/login/", {
                username: username,
                password: password,
            });

            // 3) Берём access токен из ответа
            const accessToken = response.data.access;

            // 4) Сохраняем токен в localStorage
            saveToken(accessToken);

            // 5) Переходим на страницу схем
            navigate("/diagrams");
        } catch {
            setError("Ошибка регистрации. Возможно логин уже занят.");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div style={{ padding: 30, maxWidth: 400 }}>
            <h2>Регистрация</h2>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <input
                    placeholder="Логин"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                />

                <input
                    placeholder="Пароль (минимум 6 символов)"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                />

                <button onClick={handleRegister} disabled={loading}>
                    {loading ? "Создаём..." : "Зарегистрироваться"}
                </button>

                {error && <div style={{ color: "red" }}>{error}</div>}

                <div>
                    Уже есть аккаунт? <Link to="/login">Войти</Link>
                </div>
            </div>
        </div>
    );
}
