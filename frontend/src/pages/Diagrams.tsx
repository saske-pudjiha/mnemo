import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { clearToken, getToken } from "../auth";

type Diagram = {
  id: number;
  title: string;
  data: unknown;
  created_at: string;
  updated_at: string;
};

export default function Diagrams() {
  const navigate = useNavigate();

  const [diagrams, setDiagrams] = useState<Diagram[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // поле ввода для названия новой схемы
  const [newTitle, setNewTitle] = useState("");

  // id схемы, для которой сейчас показываем подтверждение удаления
  const [deleteId, setDeleteId] = useState<number | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      navigate("/login");
      return;
    }

    loadDiagrams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // маленькая функция чтобы показывать сообщения и через 3 секунды убирать
  function showInfo(text: string) {
    setInfo(text);
    setTimeout(() => setInfo(null), 3000);
  }

  async function loadDiagrams() {
    try {
      setLoading(true);
      setError(null);

      const response = await api.get("/diagrams/");
      setDiagrams(response.data);
    } catch (e: unknown) {
      // 401 — токен протух
      if (typeof e === "object" && e !== null && "response" in e) {
        const err = e as { response?: { status?: number } };
        if (err.response?.status === 401) {
          clearToken();
          navigate("/login");
          return;
        }
      }
      setError("Не удалось загрузить список схем.");
    } finally {
      setLoading(false);
    }
  }

  async function createDiagram() {
    // убираем случай, когда название пустое
    if (newTitle.trim() === "") {
      setError("Введите название схемы.");
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const response = await api.post("/diagrams/", {
        title: newTitle.trim(),
        data: { meta: { version: 1 }, nodes: [], edges: [] },
      });

      setDiagrams([response.data, ...diagrams]);
      setNewTitle("");
      showInfo("Схема создана ✅");
    } catch {
      setError("Не удалось создать схему.");
    } finally {
      setLoading(false);
    }
  }

  // 1-й клик по "Удалить" — включаем подтверждение
  function askDelete(id: number) {
    setDeleteId(id);
  }

  // нажали "Отмена" — убираем подтверждение
  function cancelDelete() {
    setDeleteId(null);
  }

  // нажали "Да" — реально удаляем
  async function confirmDelete(id: number) {
    try {
      setLoading(true);
      setError(null);

      await api.delete(`/diagrams/${id}/`);
      setDiagrams(diagrams.filter((d) => d.id !== id));
      setDeleteId(null);
      showInfo("Схема удалена 🗑️");
    } catch {
      setError("Не удалось удалить схему.");
    } finally {
      setLoading(false);
    }
  }

  function openDiagram(id: number) {
    navigate(`/editor/${id}`);
  }

  function handleLogout() {
    clearToken();
    navigate("/login");
  }

  return (
    <div style={{ padding: 24, maxWidth: 900 }}>
      <h2>Мои мнемосхемы</h2>

      {/* Панель создания */}
      <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
        <input
          placeholder="Название новой схемы"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          style={{ flex: 1, padding: 8 }}
        />

        <button onClick={createDiagram} disabled={loading}>
          + Создать
        </button>

        <button onClick={loadDiagrams} disabled={loading}>
          Обновить
        </button>

        <button onClick={handleLogout}>Выйти</button>
      </div>

      {/* Сообщения */}
      {info && (
        <div style={{ marginBottom: 12, padding: 10, border: "1px solid #ccc" }}>
          {info}
        </div>
      )}

      {error && (
        <div style={{ color: "red", marginBottom: 12 }}>
          {error}
        </div>
      )}

      {loading && <div>Загрузка...</div>}

      {!loading && diagrams.length === 0 && <div>Схем пока нет.</div>}

      {!loading && diagrams.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {diagrams.map((d) => (
            <div
              key={d.id}
              style={{
                border: "1px solid #ccc",
                padding: 12,
                borderRadius: 8,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div>
                  <b>{d.title}</b>
                </div>
                <div style={{ fontSize: 12, opacity: 0.7 }}>
                  Обновлено: {new Date(d.updated_at).toLocaleString()}
                </div>
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => openDiagram(d.id)}>Открыть</button>

                {/* если это схема в режиме подтверждения удаления */}
                {deleteId === d.id ? (
                  <>
                    <button onClick={() => confirmDelete(d.id)} disabled={loading}>
                      Да
                    </button>
                    <button onClick={cancelDelete} disabled={loading}>
                      Отмена
                    </button>
                  </>
                ) : (
                  <button onClick={() => askDelete(d.id)} disabled={loading}>
                    Удалить
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
