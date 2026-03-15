import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Stage, Layer, Rect, Text, Group, Line, Circle } from "react-konva";
import Konva from "konva";
import { api } from "../api";
import { clearToken } from "../auth";
import type { KonvaEventObject } from "konva/lib/Node";
import React from "react";

/** -------------------------
 *  Типы данных схемы
 *  ------------------------- */

type NodeItem = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  tag?: string;
};

type PipeItem = {
  id: string;
  points: number[]; // [x1,y1,x2,y2,...]
  strokeWidth: number;
  dashed?: boolean;
};

type DiagramData = {
  meta: { version: number };
  nodes: NodeItem[];
  pipes: PipeItem[];
};

type Diagram = {
  id: number;
  title: string;
  data: unknown;
  created_at: string;
  updated_at: string;
};

/** -------------------------
 *  Guards / utils
 *  ------------------------- */

function isDiagramData(value: unknown): value is DiagramData {
  if (typeof value !== "object" || value === null) return false;
  const v = value as { meta?: unknown; nodes?: unknown; pipes?: unknown };

  const metaOk =
    typeof v.meta === "object" &&
    v.meta !== null &&
    "version" in (v.meta as object);

  return metaOk && Array.isArray(v.nodes) && Array.isArray(v.pipes);
}

function makeId() {
  // @ts-ignore
  if (typeof crypto !== "undefined" && crypto && "randomUUID" in crypto) {
    // @ts-ignore
    return crypto.randomUUID();
  }
  return "id_" + Math.random().toString(16).slice(2);
}

export default function Editor() {
  const navigate = useNavigate();
  const { id } = useParams();

  /** -------------------------
   *  Настройки
   *  ------------------------- */
  const STAGE_W = 1400;
  const STAGE_H = 800;

  const WORLD_W = 3000;
  const WORLD_H = 2000;

  const GRID = 40;

  /** -------------------------
   *  State
   *  ------------------------- */

  const [diagram, setDiagram] = useState<Diagram | null>(null);

  const [data, setData] = useState<DiagramData>({
    meta: { version: 1 },
    nodes: [],
    pipes: [],
  });

  // режимы
  const [tool, setTool] = useState<"select" | "pipe">("select");

  // выделение нод (мульти)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // выделение трубы
  const [selectedPipeId, setSelectedPipeId] = useState<string | null>(null);

  // выделенная вершина трубы (для перетаскивания точки)
  const [selectedPipeVertex, setSelectedPipeVertex] = useState<{
    pipeId: string;
    index: number; // индекс X в points (0,2,4..)
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [clipboard, setClipboard] = useState<NodeItem | null>(null);

  // zoom / pan
  const stageRef = useRef<Konva.Stage | null>(null);
  const [stageScale, setStageScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });

  // рамка выделения (только для нод)
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectStart, setSelectStart] = useState<{ x: number; y: number } | null>(
    null
  );
  const [selectRect, setSelectRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // refs для группового перетаскивания нод
  const dragStartPositionsRef = useRef<Record<string, { x: number; y: number }>>(
    {}
  );
  const dragStartPointerRef = useRef<{ x: number; y: number } | null>(null);
  const isGroupDragRef = useRef(false);

  // --- Pipe drawing state
  const [isDrawingPipe, setIsDrawingPipe] = useState(false);
  const [draftPipePoints, setDraftPipePoints] = useState<number[] | null>(null);
  const [mouseWorld, setMouseWorld] = useState<{ x: number; y: number } | null>(
    null
  );

  // drag whole pipe state
  const pipeDragStartRef = useRef<{
    pipeId: string;
    startPoints: number[];
    startPointer: { x: number; y: number };
  } | null>(null);

  // drag vertex state
  const pipeVertexDragRef = useRef<{
    pipeId: string;
    index: number;
    startPoints: number[];
    startPointer: { x: number; y: number };
  } | null>(null);

  /** -------------------------
   *  Derived
   *  ------------------------- */

  const selectedNode = useMemo(() => {
    const first = selectedIds[0];
    return data.nodes.find((n) => n.id === first) ?? null;
  }, [data.nodes, selectedIds]);

  const selectedPipe = useMemo(() => {
    if (!selectedPipeId) return null;
    return data.pipes.find((p) => p.id === selectedPipeId) ?? null;
  }, [data.pipes, selectedPipeId]);

  /** -------------------------
   *  World pointer + snapping
   *  ------------------------- */

  function getWorldPointer() {
    const stage = stageRef.current;
    if (!stage) return null;

    const p = stage.getPointerPosition();
    if (!p) return null;

    return {
      x: (p.x - stagePos.x) / stageScale,
      y: (p.y - stagePos.y) / stageScale,
    };
  }

  function snap(v: number) {
    return Math.round(v / GRID) * GRID;
  }

  function snapPoint(p: { x: number; y: number }) {
    return { x: snap(p.x), y: snap(p.y) };
  }

  // В SCADA чаще любят ортогональные линии: под 90°
  function orthoFromLast(last: { x: number; y: number }, cur: { x: number; y: number }) {
    const dx = Math.abs(cur.x - last.x);
    const dy = Math.abs(cur.y - last.y);
    if (dx >= dy) return { x: cur.x, y: last.y }; // горизонталь
    return { x: last.x, y: cur.y }; // вертикаль
  }

  /** -------------------------
   *  Load / Save
   *  ------------------------- */

  useEffect(() => {
    if (!id) return;
    loadDiagram();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function loadDiagram() {
    try {
      setLoading(true);
      setError(null);

      const response = await api.get(`/diagrams/${id}/`);
      const d: Diagram = response.data;

      setDiagram(d);

      if (isDiagramData(d.data)) {
        setData(d.data);
      } else {
        setData({ meta: { version: 1 }, nodes: [], pipes: [] });
      }

      setSelectedIds([]);
      setSelectedPipeId(null);
      setSelectedPipeVertex(null);

      setTool("select");
      setIsDrawingPipe(false);
      setDraftPipePoints(null);
    } catch (e: unknown) {
      if (typeof e === "object" && e !== null && "response" in e) {
        const err = e as { response?: { status?: number } };
        if (err.response?.status === 401) {
          clearToken();
          navigate("/login");
          return;
        }
      }
      setError("Не удалось загрузить схему.");
    } finally {
      setLoading(false);
    }
  }

  async function saveDiagram() {
    if (!diagram) return;

    try {
      setSaving(true);
      setError(null);

      await api.put(`/diagrams/${diagram.id}/`, {
        title: diagram.title,
        data: data,
      });
    } catch {
      setError("Не удалось сохранить схему.");
    } finally {
      setSaving(false);
    }
  }

  /** -------------------------
   *  Nodes CRUD
   *  ------------------------- */

  function addEquipment() {
    const newNode: NodeItem = {
      id: makeId(),
      x: 100,
      y: 100,
      width: 160,
      height: 80,
      name: "Оборудование",
      tag: "",
    };

    setData((prev) => ({ ...prev, nodes: [...prev.nodes, newNode] }));
    setSelectedIds([newNode.id]);
    setSelectedPipeId(null);
    setSelectedPipeVertex(null);
  }

  function deleteSelected() {
    // если выбрана вершина трубы — игнор, удаляем по selectedPipeId
    if (selectedPipeId) {
      setData((prev) => ({
        ...prev,
        pipes: prev.pipes.filter((p) => p.id !== selectedPipeId),
      }));
      setSelectedPipeId(null);
      setSelectedPipeVertex(null);
      return;
    }

    if (selectedIds.length === 0) return;

    setData((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => !selectedIds.includes(n.id)),
    }));

    setSelectedIds([]);
  }

  function duplicateSelected() {
    if (selectedIds.length === 0) return;

    const selected = data.nodes.filter((n) => selectedIds.includes(n.id));

    const copies = selected.map((n) => ({
      ...n,
      id: makeId(),
      x: n.x + 20,
      y: n.y + 20,
    }));

    setData((prev) => ({ ...prev, nodes: [...prev.nodes, ...copies] }));
    setSelectedIds(copies.map((c) => c.id));
    setSelectedPipeId(null);
    setSelectedPipeVertex(null);
  }

  function updateSelectedField(field: "name" | "tag", value: string) {
    const id0 = selectedIds[0];
    if (!id0) return;

    setData((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id0 ? { ...n, [field]: value } : n)),
    }));
  }

  function updateSelectedXY(field: "x" | "y", value: number) {
    const id0 = selectedIds[0];
    if (!id0) return;

    const anchor = data.nodes.find((n) => n.id === id0);
    if (!anchor) return;

    const dx = field === "x" ? value - anchor.x : 0;
    const dy = field === "y" ? value - anchor.y : 0;

    if (selectedIds.length === 1) {
      setData((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === id0 ? { ...n, [field]: value } : n)),
      }));
      return;
    }

    setData((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        selectedIds.includes(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n
      ),
    }));
  }

  function moveNode(id: string, x: number, y: number) {
    setData((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
    }));
  }

  /** -------------------------
   *  Pipes helpers
   *  ------------------------- */

  function commitDraftPipe() {
    if (!draftPipePoints || draftPipePoints.length < 4) {
      // меньше 2 точек — не сохраняем
      setIsDrawingPipe(false);
      setDraftPipePoints(null);
      return;
    }

    // убираем подряд одинаковые точки
    const cleaned: number[] = [];
    for (let i = 0; i < draftPipePoints.length; i += 2) {
      const x = draftPipePoints[i];
      const y = draftPipePoints[i + 1];
      const lx = cleaned[cleaned.length - 2];
      const ly = cleaned[cleaned.length - 1];
      if (cleaned.length === 0 || x !== lx || y !== ly) {
        cleaned.push(x, y);
      }
    }
    if (cleaned.length < 4) {
      setIsDrawingPipe(false);
      setDraftPipePoints(null);
      return;
    }

    const newPipe: PipeItem = {
      id: makeId(),
      points: cleaned,
      strokeWidth: 6,
      dashed: false,
    };

    setData((prev) => ({ ...prev, pipes: [...prev.pipes, newPipe] }));
    setSelectedPipeId(newPipe.id);
    setSelectedPipeVertex(null);

    setIsDrawingPipe(false);
    setDraftPipePoints(null);
  }

  function movePipeByDelta(pipeId: string, dx: number, dy: number, startPoints?: number[]) {
    const base = startPoints;
    setData((prev) => ({
      ...prev,
      pipes: prev.pipes.map((p) => {
        if (p.id !== pipeId) return p;
        const pts = base ?? p.points;
        const next = pts.map((v, i) => (i % 2 === 0 ? v + dx : v + dy));
        return { ...p, points: next };
      }),
    }));
  }

  function movePipeVertex(
    pipeId: string,
    index: number,
    dx: number,
    dy: number,
    startPoints: number[]
  ) {
    setData((prev) => ({
      ...prev,
      pipes: prev.pipes.map((p) => {
        if (p.id !== pipeId) return p;
        const next = [...startPoints];
        next[index] = startPoints[index] + dx;
        next[index + 1] = startPoints[index + 1] + dy;
        return { ...p, points: next };
      }),
    }));
  }

  /** -------------------------
   *  Keyboard
   *  ------------------------- */

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping = tag === "input" || tag === "textarea";
      if (isTyping) return;

      if (e.key === "Escape") {
        // отмена рисования трубы
        if (isDrawingPipe) {
          setIsDrawingPipe(false);
          setDraftPipePoints(null);
        }
        setSelectedPipeVertex(null);
        return;
      }

      if (e.key === "Enter") {
        if (isDrawingPipe) {
          commitDraftPipe();
          return;
        }
      }

      if (e.key === "Delete") {
        deleteSelected();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        if (selectedNode) setClipboard(selectedNode);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        if (clipboard) {
          const pasted: NodeItem = {
            ...clipboard,
            id: makeId(),
            x: clipboard.x + 30,
            y: clipboard.y + 30,
          };
          setData((prev) => ({ ...prev, nodes: [...prev.nodes, pasted] }));
          setSelectedIds([pasted.id]);
          setSelectedPipeId(null);
          setSelectedPipeVertex(null);
        }
        return;
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNode, clipboard, selectedIds, selectedPipeId, isDrawingPipe, draftPipePoints]);

  /** -------------------------
   *  Zoom
   *  ------------------------- */

  function handleWheel(e: KonvaEventObject<WheelEvent>) {
    e.evt.preventDefault();

    const stage = stageRef.current;
    if (!stage) return;

    const oldScale = stageScale;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const mousePointTo = {
      x: (pointer.x - stagePos.x) / oldScale,
      y: (pointer.y - stagePos.y) / oldScale,
    };

    const direction = e.evt.deltaY > 0 ? -1 : 1;
    const scaleBy = 1.06;

    let newScale = oldScale;
    if (direction > 0) newScale = oldScale * scaleBy;
    else newScale = oldScale / scaleBy;

    newScale = Math.max(0.2, Math.min(3, newScale));

    const newPos = {
      x: pointer.x - mousePointTo.x * newScale,
      y: pointer.y - mousePointTo.y * newScale,
    };

    setStageScale(newScale);
    setStagePos(newPos);
  }

  /** -------------------------
   *  Mouse: pan / select box / pipe draw
   *  ------------------------- */

  function handleMouseDown(e: KonvaEventObject<MouseEvent>) {
    // pan — middle button
    if (e.evt.button === 1) {
      const stage = stageRef.current;
      if (!stage) return;
      stage.draggable(true);
      stage.startDrag();
      return;
    }

    if (e.evt.button !== 0) return;

    const clickedOnEmpty = e.target === e.target.getStage();
    if (!clickedOnEmpty) return;

    // кликаем в пустоту: снимаем выделения
    setSelectedPipeVertex(null);

    if (tool === "select") {
      setSelectedIds([]);
      setSelectedPipeId(null);

      // рамка выделения только для нод
      const wp0 = getWorldPointer();
      if (!wp0) return;

      setIsSelecting(true);
      setSelectStart(wp0);
      setSelectRect({ x: wp0.x, y: wp0.y, width: 0, height: 0 });
      return;
    }

    // tool === "pipe"
    setSelectedIds([]);
    setSelectedPipeId(null);

    const wp = getWorldPointer();
    if (!wp) return;

    const p = snapPoint(wp);

    if (!isDrawingPipe) {
      // старт трубы: две одинаковые точки (чтобы была "последняя" для превью)
      setIsDrawingPipe(true);
      setDraftPipePoints([p.x, p.y, p.x, p.y]);
      return;
    }

    // добавляем новую точку (ортогонально от последней фиксированной)
    setDraftPipePoints((prev) => {
      if (!prev || prev.length < 2) return [p.x, p.y, p.x, p.y];

      const lastFixed = { x: prev[prev.length - 4], y: prev[prev.length - 3] };
      const ortho = orthoFromLast(lastFixed, p);

      // перед добавлением: обновим "текущую" (последнюю) на ортогональную
      const next = [...prev];
      next[next.length - 2] = ortho.x;
      next[next.length - 1] = ortho.y;

      // и добавим новую "текущую" для превью (копию)
      next.push(ortho.x, ortho.y);
      return next;
    });
  }

  function handleMouseMove() {
    const wp = getWorldPointer();
    if (wp) setMouseWorld(snapPoint(wp));

    // если тянем рамку выделения
    if (isSelecting && selectStart) {
      if (!wp) return;

      const x = Math.min(selectStart.x, wp.x);
      const y = Math.min(selectStart.y, wp.y);
      const width = Math.abs(wp.x - selectStart.x);
      const height = Math.abs(wp.y - selectStart.y);

      setSelectRect({ x, y, width, height });
      return;
    }

    // preview трубы: обновляем последнюю точку к мыши (ортогонально)
    if (tool === "pipe" && isDrawingPipe && draftPipePoints && mouseWorld) {
      const pts = draftPipePoints;
      if (pts.length < 4) return;

      const lastFixed = { x: pts[pts.length - 4], y: pts[pts.length - 3] };
      const ortho = orthoFromLast(lastFixed, mouseWorld);

      if (ortho.x === pts[pts.length - 2] && ortho.y === pts[pts.length - 1]) return;

      const next = [...pts];
      next[next.length - 2] = ortho.x;
      next[next.length - 1] = ortho.y;
      setDraftPipePoints(next);
    }
  }

  function handleMouseUp() {
    const stage = stageRef.current;
    if (!stage) return;

    stage.draggable(false);

    // завершить drag pipe / vertex (если вдруг)
    pipeDragStartRef.current = null;
    pipeVertexDragRef.current = null;

    // рамка выделения
    if (isSelecting && selectRect) {
      const r = selectRect;

      const picked = data.nodes
        .filter((n) => {
          const nx1 = n.x;
          const ny1 = n.y;
          const nx2 = n.x + n.width;
          const ny2 = n.y + n.height;

          const rx1 = r.x;
          const ry1 = r.y;
          const rx2 = r.x + r.width;
          const ry2 = r.y + r.height;

          return nx1 < rx2 && nx2 > rx1 && ny1 < ry2 && ny2 > ry1;
        })
        .map((n) => n.id);

      setSelectedIds(picked);
    }

    setIsSelecting(false);
    setSelectStart(null);
    setSelectRect(null);
  }

  function handleDblClick(e: KonvaEventObject<MouseEvent>) {
    // double click завершает трубу
    if (tool === "pipe" && isDrawingPipe) {
      e.evt.preventDefault();
      commitDraftPipe();
    }
  }

  /** -------------------------
   *  Grid
   *  ------------------------- */

  const gridLines = useMemo(() => {
    const lines: React.ReactNode[] = [];

    for (let x = 0; x <= WORLD_W; x += GRID) {
      lines.push(
        <Line
          key={"v" + x}
          points={[x, 0, x, WORLD_H]}
          stroke="#e5e5e5"
          strokeWidth={1}
          listening={false}
        />
      );
    }

    for (let y = 0; y <= WORLD_H; y += GRID) {
      lines.push(
        <Line
          key={"h" + y}
          points={[0, y, WORLD_W, y]}
          stroke="#e5e5e5"
          strokeWidth={1}
          listening={false}
        />
      );
    }

    return lines;
  }, []);

  /** -------------------------
   *  UI
   *  ------------------------- */

  return (
    <div style={{ padding: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button onClick={() => navigate("/diagrams")}>← Назад</button>

        <div style={{ fontWeight: 700 }}>
          {diagram ? `Редактор: ${diagram.title}` : "Редактор"}
        </div>

        <button onClick={addEquipment} disabled={loading}>
          + Оборудование
        </button>

        <button
          onClick={() => {
            setTool((t) => (t === "select" ? "pipe" : "select"));
            setSelectedPipeVertex(null);
            setSelectedPipeId(null);
            setSelectedIds([]);
            setIsSelecting(false);
            setSelectRect(null);
            setSelectStart(null);

            // при переключении выключаем недорисованную трубу
            setIsDrawingPipe(false);
            setDraftPipePoints(null);
          }}
        >
          {tool === "pipe" ? "Труба: ВЫКЛ" : "Труба: ВКЛ"}
        </button>

        <button onClick={duplicateSelected} disabled={selectedIds.length === 0}>
          Копировать
        </button>

        <button onClick={deleteSelected} disabled={selectedIds.length === 0 && !selectedPipeId}>
          Удалить
        </button>

        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button onClick={saveDiagram} disabled={saving || loading}>
            {saving ? "Сохраняю..." : "Сохранить"}
          </button>
        </div>
      </div>

      {error && <div style={{ marginTop: 10, color: "red" }}>{error}</div>}
      {loading && <div style={{ marginTop: 10 }}>Загрузка...</div>}

      {!loading && (
        <div style={{ display: "flex", gap: 16, marginTop: 16 }}>
          <div style={{ border: "1px solid #ccc", borderRadius: 8 }}>
            <Stage
              ref={stageRef}
              width={STAGE_W}
              height={STAGE_H}
              scaleX={stageScale}
              scaleY={stageScale}
              x={stagePos.x}
              y={stagePos.y}
              onWheel={handleWheel}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onDblClick={handleDblClick}
            >
              <Layer>
                {/* фон */}
                <Rect
                  x={0}
                  y={0}
                  width={WORLD_W}
                  height={WORLD_H}
                  fill="white"
                  listening={false}
                />

                {/* сетка */}
                {gridLines}

                {/* трубы (под оборудованием) */}
                {data.pipes.map((p) => {
                  const isSel = p.id === selectedPipeId;
                  return (
                    <Line
                      key={p.id}
                      points={p.points}
                      stroke="#777"
                      strokeWidth={p.strokeWidth}
                      lineCap="round"
                      lineJoin="round"
                      dash={p.dashed ? [10, 8] : undefined}
                      hitStrokeWidth={Math.max(16, p.strokeWidth + 10)}
                      onClick={(e) => {
                        e.cancelBubble = true;
                        setSelectedPipeId(p.id);
                        setSelectedPipeVertex(null);
                        setSelectedIds([]);
                      }}
                      onDragStart={(e) => {
                        // drag whole pipe (только в select режиме)
                        if (tool !== "select") return;
                        if (selectedPipeId !== p.id) {
                          setSelectedPipeId(p.id);
                          setSelectedPipeVertex(null);
                          setSelectedIds([]);
                        }

                        const wp = getWorldPointer();
                        if (!wp) return;

                        pipeDragStartRef.current = {
                          pipeId: p.id,
                          startPoints: [...p.points],
                          startPointer: wp,
                        };

                        // отключим нативный drag Konva.Line (мы двигаем через setData)
                        // поэтому просто предотвращаем
                        e.target.stopDrag();
                      }}
                      onMouseDown={(e) => {
                        // ЛКМ по трубе: начинаем "ручной drag" (мы не используем draggable)
                        if (tool !== "select") return;
                        if (e.evt.button !== 0) return;

                        e.cancelBubble = true;

                        const wp = getWorldPointer();
                        if (!wp) return;

                        if (selectedPipeId !== p.id) {
                          setSelectedPipeId(p.id);
                          setSelectedPipeVertex(null);
                          setSelectedIds([]);
                        }

                        pipeDragStartRef.current = {
                          pipeId: p.id,
                          startPoints: [...p.points],
                          startPointer: wp,
                        };
                      }}
                      onMouseMove={(e) => {
                        // двигаем трубу, если тянем её
                        const st = pipeDragStartRef.current;
                        if (!st) return;
                        if (st.pipeId !== p.id) return;

                        const wp = getWorldPointer();
                        if (!wp) return;

                        const dx = wp.x - st.startPointer.x;
                        const dy = wp.y - st.startPointer.y;

                        movePipeByDelta(st.pipeId, dx, dy, st.startPoints);
                      }}
                      onMouseUp={() => {
                        pipeDragStartRef.current = null;
                      }}
                      listening={true}
                    />
                  );
                })}

                {/* draft труба (превью) */}
                {tool === "pipe" && isDrawingPipe && draftPipePoints && (
                  <Line
                    points={draftPipePoints}
                    stroke="#777"
                    strokeWidth={6}
                    lineCap="round"
                    lineJoin="round"
                    dash={[10, 8]}
                    listening={false}
                  />
                )}

                {/* ручки вершин для выбранной трубы */}
                {tool === "select" &&
                  selectedPipe &&
                  selectedPipe.points.map((_, i) => {
                    if (i % 2 !== 0) return null;
                    const x = selectedPipe.points[i];
                    const y = selectedPipe.points[i + 1];
                    const isV =
                      selectedPipeVertex?.pipeId === selectedPipe.id &&
                      selectedPipeVertex.index === i;

                    return (
                      <Circle
                        key={selectedPipe.id + "_v_" + i}
                        x={x}
                        y={y}
                        radius={6}
                        fill={isV ? "orange" : "white"}
                        stroke="black"
                        strokeWidth={1}
                        hitStrokeWidth={16}
                        onMouseDown={(e) => {
                          if (tool !== "select") return;
                          if (e.evt.button !== 0) return;
                          e.cancelBubble = true;

                          const wp = getWorldPointer();
                          if (!wp) return;

                          setSelectedPipeId(selectedPipe.id);
                          setSelectedPipeVertex({ pipeId: selectedPipe.id, index: i });
                          setSelectedIds([]);

                          pipeVertexDragRef.current = {
                            pipeId: selectedPipe.id,
                            index: i,
                            startPoints: [...selectedPipe.points],
                            startPointer: wp,
                          };
                        }}
                        onMouseMove={() => {
                          const st = pipeVertexDragRef.current;
                          if (!st) return;
                          if (st.pipeId !== selectedPipe.id || st.index !== i) return;

                          const wp = getWorldPointer();
                          if (!wp) return;

                          const dx = snap(wp.x) - snap(st.startPointer.x);
                          const dy = snap(wp.y) - snap(st.startPointer.y);

                          movePipeVertex(st.pipeId, st.index, dx, dy, st.startPoints);
                        }}
                        onMouseUp={() => {
                          pipeVertexDragRef.current = null;
                        }}
                      />
                    );
                  })}

                {/* рамка выделения */}
                {selectRect && (
                  <Rect
                    x={selectRect.x}
                    y={selectRect.y}
                    width={selectRect.width}
                    height={selectRect.height}
                    fill="rgba(0, 120, 255, 0.15)"
                    stroke="rgb(0, 120, 255)"
                    strokeWidth={1}
                    listening={false}
                  />
                )}

                {/* nodes */}
                {data.nodes.map((node) => {
                  const isSelected = selectedIds.includes(node.id);

                  return (
                    <Group
                      key={node.id}
                      x={node.x}
                      y={node.y}
                      draggable={tool === "select"}
                      onClick={(e) => {
                        e.cancelBubble = true;

                        // в режиме pipe клики по нодам не должны мешать рисованию
                        if (tool === "pipe") return;

                        const add = e.evt.shiftKey;
                        setSelectedPipeId(null);
                        setSelectedPipeVertex(null);

                        if (!add) setSelectedIds([node.id]);
                        else
                          setSelectedIds((prev) =>
                            prev.includes(node.id) ? prev : [...prev, node.id]
                          );
                      }}
                      onTap={() => {
                        if (tool === "pipe") return;
                        if (!selectedIds.includes(node.id)) setSelectedIds([node.id]);
                      }}
                      onDragStart={(e) => {
                        if (tool !== "select") return;

                        setSelectedPipeId(null);
                        setSelectedPipeVertex(null);

                        if (!selectedIds.includes(node.id)) {
                          setSelectedIds([node.id]);
                          isGroupDragRef.current = false;
                          return;
                        }

                        if (selectedIds.length > 1) {
                          isGroupDragRef.current = true;

                          const map: Record<string, { x: number; y: number }> = {};
                          data.nodes.forEach((n) => {
                            if (selectedIds.includes(n.id)) map[n.id] = { x: n.x, y: n.y };
                          });
                          dragStartPositionsRef.current = map;

                          const stage = stageRef.current;
                          const p = stage?.getPointerPosition();
                          if (p) {
                            dragStartPointerRef.current = {
                              x: (p.x - stagePos.x) / stageScale,
                              y: (p.y - stagePos.y) / stageScale,
                            };
                          } else {
                            dragStartPointerRef.current = null;
                          }

                          const start = map[node.id];
                          if (start) e.target.position({ x: start.x, y: start.y });
                        } else {
                          isGroupDragRef.current = false;
                        }
                      }}
                      onDragMove={(e) => {
                        if (!isGroupDragRef.current) return;

                        const stage = stageRef.current;
                        const p = stage?.getPointerPosition();
                        const startP = dragStartPointerRef.current;
                        if (!p || !startP) return;

                        const worldNow = {
                          x: (p.x - stagePos.x) / stageScale,
                          y: (p.y - stagePos.y) / stageScale,
                        };

                        const dx = worldNow.x - startP.x;
                        const dy = worldNow.y - startP.y;

                        const startMap = dragStartPositionsRef.current;

                        setData((prev) => ({
                          ...prev,
                          nodes: prev.nodes.map((n) =>
                            selectedIds.includes(n.id) && startMap[n.id]
                              ? { ...n, x: startMap[n.id].x + dx, y: startMap[n.id].y + dy }
                              : n
                          ),
                        }));

                        const start = startMap[node.id];
                        if (start) e.target.position({ x: start.x + dx, y: start.y + dy });
                      }}
                      onDragEnd={(e) => {
                        if (!isGroupDragRef.current) {
                          moveNode(node.id, e.target.x(), e.target.y());
                          return;
                        }
                        isGroupDragRef.current = false;
                        dragStartPointerRef.current = null;
                        dragStartPositionsRef.current = {};
                      }}
                    >
                      <Rect
                        x={0}
                        y={0}
                        width={node.width}
                        height={node.height}
                        fill="white"
                        stroke="black"
                        strokeWidth={isSelected ? 3 : 1}
                      />

                      <Text
                        x={8}
                        y={8}
                        width={node.width - 16}
                        height={node.height - 16}
                        fontSize={14}
                        fill="black"
                        text={
                          node.tag && node.tag.trim() !== ""
                            ? `${node.name}\n${node.tag}`
                            : node.name
                        }
                        listening={false}
                      />
                    </Group>
                  );
                })}
              </Layer>
            </Stage>
          </div>

          {/* Правая панель (оставил, потому что она нужна для name/tag/x/y) */}
          <div style={{ width: 340 }}>
            <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>Инструменты</div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <button onClick={addEquipment}>Добавить оборудование</button>

                <button onClick={duplicateSelected} disabled={selectedIds.length === 0}>
                  Копировать
                </button>

                <button onClick={deleteSelected} disabled={selectedIds.length === 0 && !selectedPipeId}>
                  Удалить
                </button>

                <button
                  onClick={() => {
                    setTool((t) => (t === "select" ? "pipe" : "select"));
                    setSelectedPipeVertex(null);
                    setSelectedPipeId(null);
                    setSelectedIds([]);
                    setIsDrawingPipe(false);
                    setDraftPipePoints(null);
                  }}
                >
                  {tool === "pipe" ? "Режим трубы: ВЫКЛ" : "Режим трубы: ВКЛ"}
                </button>

                {tool === "pipe" && (
                  <button
                    onClick={() => {
                      if (isDrawingPipe) commitDraftPipe();
                    }}
                    disabled={!isDrawingPipe}
                  >
                    Готово (Enter / DoubleClick)
                  </button>
                )}
              </div>

              <div style={{ marginTop: 10, fontSize: 12, opacity: 0.7 }}>
                Панорамирование: средняя кнопка мыши (колёсико) + перетаскивание
                <br />
                Зум: колесо мыши
                <br />
                Выделение рамкой: ЛКМ по пустому месту + потянуть (только в Select)
                <br />
                Труба: клики по пустоте добавляют точки (90°), Enter/DoubleClick — завершить
                <br />
                Трубу можно выделить кликом. В Select: перетаскивай трубу или её точки.
              </div>
            </div>

            <div style={{ height: 12 }} />

            <div style={{ border: "1px solid #ccc", borderRadius: 8, padding: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>Свойства</div>

              {selectedPipeId && selectedPipe && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>
                    Выбрана труба: <b>{selectedPipeId}</b>
                  </div>

                  <div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>Толщина</div>
                    <input
                      type="number"
                      value={selectedPipe.strokeWidth}
                      onChange={(e) => {
                        const w = Math.max(1, Number(e.target.value) || 1);
                        setData((prev) => ({
                          ...prev,
                          pipes: prev.pipes.map((p) =>
                            p.id === selectedPipeId ? { ...p, strokeWidth: w } : p
                          ),
                        }));
                      }}
                      style={{ width: "100%", padding: 8 }}
                    />
                  </div>

                  <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input
                      type="checkbox"
                      checked={!!selectedPipe.dashed}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setData((prev) => ({
                          ...prev,
                          pipes: prev.pipes.map((p) =>
                            p.id === selectedPipeId ? { ...p, dashed: v } : p
                          ),
                        }));
                      }}
                    />
                    <span style={{ fontSize: 12, opacity: 0.85 }}>Пунктир</span>
                  </label>

                  <div style={{ fontSize: 12, opacity: 0.7 }}>
                    Delete — удалить трубу.
                  </div>
                </div>
              )}

              {!selectedPipeId && !selectedNode && <div>Выбери элемент или трубу.</div>}

              {!selectedPipeId && selectedNode && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>Название</div>
                    <input
                      value={selectedNode.name}
                      onChange={(e) => updateSelectedField("name", e.target.value)}
                      style={{ width: "100%", padding: 8 }}
                    />
                  </div>

                  <div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>Тег</div>
                    <input
                      value={selectedNode.tag ?? ""}
                      onChange={(e) => updateSelectedField("tag", e.target.value)}
                      style={{ width: "100%", padding: 8 }}
                    />
                  </div>

                  <div style={{ display: "flex", gap: 8 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 12, opacity: 0.7 }}>X</div>
                      <input
                        type="number"
                        value={Math.round(selectedNode.x)}
                        onChange={(e) => updateSelectedXY("x", Number(e.target.value))}
                        style={{ width: "100%", padding: 8 }}
                      />
                    </div>

                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 12, opacity: 0.7 }}>Y</div>
                      <input
                        type="number"
                        value={Math.round(selectedNode.y)}
                        onChange={(e) => updateSelectedXY("y", Number(e.target.value))}
                        style={{ width: "100%", padding: 8 }}
                      />
                    </div>
                  </div>

                  <div style={{ fontSize: 12, opacity: 0.7 }}>
                    Сейчас свойства показываются для первого выбранного элемента.
                  </div>
                </div>
              )}
            </div>

            {selectedIds.length > 1 && (
              <div style={{ marginTop: 10, fontSize: 12, opacity: 0.7 }}>
                Выделено элементов: <b>{selectedIds.length}</b>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}