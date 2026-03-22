import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { clearToken, getToken } from "../auth";
import "./Auth.css";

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
  const [newTitle, setNewTitle] = useState("");
  const [deleteId, setDeleteId] = useState<number | null>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      navigate("/login");
      return;
    }

    loadDiagrams();
  }, []);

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
    } catch {
      setError("Не удалось загрузить список схем.");
    } finally {
      setLoading(false);
    }
  }

  async function createDiagram() {
    if (!newTitle.trim()) {
      setError("Введите название схемы.");
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const response = await api.post("/diagrams/", {
        title: newTitle.trim(),
        data: { meta: { version: 1 }, nodes: [], pipes: [] },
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

  async function confirmDelete(id: number) {
    try {
      setLoading(true);
      await api.delete(`/diagrams/${id}/`);
      setDiagrams(diagrams.filter((d) => d.id !== id));
      setDeleteId(null);
      showInfo("Схема удалена");
    } catch {
      setError("Ошибка удаления.");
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
    <div className="diagrams-page">
      <div className="diagrams-container">

        <div className="diagrams-header">
          <div className="diagrams-title">Мои мнемосхемы</div>
          <button className="btn btn-secondary" onClick={handleLogout}>
            Выйти
          </button>
        </div>

        <div className="diagrams-toolbar">
          <input
            className="diagrams-input"
            placeholder="Название новой схемы..."
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />

          <button className="btn btn-primary" onClick={createDiagram}>
            + Создать
          </button>

          <button className="btn btn-secondary" onClick={loadDiagrams}>
            Обновить
          </button>
        </div>

        {info && <div className="info-box">{info}</div>}
        {error && <div className="error-box">{error}</div>}

        {loading && <div>Загрузка...</div>}

        {!loading && diagrams.length === 0 && (
          <div style={{ opacity: 0.7 }}>Схем пока нет.</div>
        )}

        <div className="diagrams-grid">
          {diagrams.map((d) => (
            <div key={d.id} className="diagram-card">
              <div>
                <div className="diagram-title">{d.title}</div>
                <div className="diagram-date">
                  Обновлено: {new Date(d.updated_at).toLocaleString()}
                </div>
              </div>

              <div className="diagram-actions">
                <button
                  className="btn btn-primary"
                  onClick={() => openDiagram(d.id)}
                >
                  Открыть
                </button>

                {deleteId === d.id ? (
                  <>
                    <button
                      className="btn btn-danger"
                      onClick={() => confirmDelete(d.id)}
                    >
                      Да
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => setDeleteId(null)}
                    >
                      Отмена
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btn-danger"
                    onClick={() => setDeleteId(d.id)}
                  >
                    Удалить
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}