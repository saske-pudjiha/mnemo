import { buildSimulationEvents, type EventLogItem } from "../simulation/eventLog";
import { downloadDiagramJson, readDiagramJsonFile } from "../utils/diagramFile";
import { Stage, Layer, Rect, Text, Group, Line, Circle } from "react-konva";
import { simulateDiagramStep } from "../simulation/simulator";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { KonvaEventObject } from "konva/lib/Node";
import { clearToken } from "../auth";
import { api } from "../api";
import Konva from "konva";
import React from "react";

type NodeKind = "equipment" | "pump" | "valve" | "tank" | "label";
type NodeStatus = "normal" | "warning" | "alarm";

type NodeItem = {
  id: string;
  kind: NodeKind;
  status: NodeStatus;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  tag?: string;
  currentValue?: string;
  unit?: string;
};

type PipeItem = {
  id: string;
  points: number[];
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

function isNodeKind(v: unknown): v is NodeKind {
  return (
    v === "equipment" ||
    v === "pump" ||
    v === "valve" ||
    v === "tank" ||
    v === "label"
  );
}

function isNodeStatus(v: unknown): v is NodeStatus {
  return v === "normal" || v === "warning" || v === "alarm";
}

function normalizeNode(raw: unknown): NodeItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const n = raw as Partial<NodeItem>;

  if (
    typeof n.id !== "string" ||
    typeof n.x !== "number" ||
    typeof n.y !== "number" ||
    typeof n.width !== "number" ||
    typeof n.height !== "number" ||
    typeof n.name !== "string"
  ) {
    return null;
  }

  return {
    id: n.id,
    x: n.x,
    y: n.y,
    width: n.width,
    height: n.height,
    name: n.name,
    tag: typeof n.tag === "string" ? n.tag : "",
    kind: isNodeKind(n.kind) ? n.kind : "equipment",
    status: isNodeStatus(n.status) ? n.status : "normal",
    currentValue: typeof n.currentValue === "string" ? n.currentValue : "",
    unit: typeof n.unit === "string" ? n.unit : "",
  };
}

function normalizePipe(raw: unknown): PipeItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Partial<PipeItem>;

  if (
    typeof p.id !== "string" ||
    !Array.isArray(p.points) ||
    typeof p.strokeWidth !== "number"
  ) {
    return null;
  }

  const pointsOk = p.points.every((v) => typeof v === "number");
  if (!pointsOk) return null;

  return {
    id: p.id,
    points: p.points,
    strokeWidth: p.strokeWidth,
    dashed: !!p.dashed,
  };
}

function normalizeDiagramData(value: unknown): DiagramData {
  if (typeof value !== "object" || value === null) {
    return { meta: { version: 1 }, nodes: [], pipes: [] };
  }

  const v = value as {
    meta?: unknown;
    nodes?: unknown;
    pipes?: unknown;
  };

  const version =
    typeof v.meta === "object" &&
    v.meta !== null &&
    "version" in (v.meta as object) &&
    typeof (v.meta as { version?: unknown }).version === "number"
      ? (v.meta as { version: number }).version
      : 1;

  const nodes = Array.isArray(v.nodes)
    ? v.nodes.map(normalizeNode).filter((n): n is NodeItem => n !== null)
    : [];

  const pipes = Array.isArray(v.pipes)
    ? v.pipes.map(normalizePipe).filter((p): p is PipeItem => p !== null)
    : [];

  return {
    meta: { version },
    nodes,
    pipes,
  };
}

function makeId() {
  // @ts-ignore
  if (typeof crypto !== "undefined" && crypto && "randomUUID" in crypto) {
    // @ts-ignore
    return crypto.randomUUID();
  }
  return "id_" + Math.random().toString(16).slice(2);
}

function getStatusColors(status: NodeStatus) {
  if (status === "alarm") {
    return {
      stroke: "#b91c1c",
      fill: "#fee2e2",
      indicator: "#ef4444",
    };
  }

  if (status === "warning") {
    return {
      stroke: "#b45309",
      fill: "#fef3c7",
      indicator: "#f59e0b",
    };
  }

  return {
    stroke: "#374151",
    fill: "#f9fafb",
    indicator: "#22c55e",
  };
}

function getKindLabel(kind: NodeKind) {
  switch (kind) {
    case "equipment":
      return "Оборудование";
    case "pump":
      return "Насос";
    case "valve":
      return "Клапан";
    case "tank":
      return "Ёмкость";
    case "label":
      return "Текст";
  }
}

export default function Editor() {
  const navigate = useNavigate();
  const { id } = useParams();

  const LEFT_PANEL_W = 220;
  const RIGHT_PANEL_W = 420;

  const [viewport, setViewport] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  });

  useEffect(() => {
    function onResize() {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    }

    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const STAGE_W = Math.max(500, viewport.width - LEFT_PANEL_W - RIGHT_PANEL_W - 80);
  const STAGE_H = Math.max(500, viewport.height - 110);

  const WORLD_W = 6000;
  const WORLD_H = 4000;
  const GRID = 40;

  const [diagram, setDiagram] = useState<Diagram | null>(null);

  const [data, setData] = useState<DiagramData>({
    meta: { version: 1 },
    nodes: [],
    pipes: [],
  });

  const [tool, setTool] = useState<"select" | "pipe">("select");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedPipeIds, setSelectedPipeIds] = useState<string[]>([]);
  const [selectedPipeVertex, setSelectedPipeVertex] = useState<{
    pipeId: string;
    index: number;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [eventLog, setEventLog] = useState<EventLogItem[]>([]);
  const [clipboard, setClipboard] = useState<NodeItem | null>(null);

  const stageRef = useRef<Konva.Stage | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [stageScale, setStageScale] = useState(1);
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });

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

  const dragStartPositionsRef = useRef<Record<string, { x: number; y: number }>>(
    {}
  );
  const pipeDragGroupStartRef = useRef<Record<string, number[]>>({});
  const dragStartPointerRef = useRef<{ x: number; y: number } | null>(null);
  const isGroupDragRef = useRef(false);

  const [isDrawingPipe, setIsDrawingPipe] = useState(false);
  const [draftPipePoints, setDraftPipePoints] = useState<number[] | null>(null);

  const pipeDragStartRef = useRef<{
    pipeId: string;
    startPoints: number[];
    startPointer: { x: number; y: number };
  } | null>(null);

  const pipeVertexDragRef = useRef<{
    pipeId: string;
    index: number;
    startPoints: number[];
    startPointer: { x: number; y: number };
  } | null>(null);

  const selectedNode = useMemo(() => {
    const first = selectedIds[0];
    return data.nodes.find((n) => n.id === first) ?? null;
  }, [data.nodes, selectedIds]);

  const selectedNodeId = selectedIds.length > 0 ? selectedIds[0] : null;

  const selectedPipe = useMemo(() => {
    const first = selectedPipeIds[0];
    if (!first) return null;
    return data.pipes.find((p) => p.id === first) ?? null;
  }, [data.pipes, selectedPipeIds]);

  const visibleEventLog = useMemo(() => {
    if (selectedPipeIds.length > 0) return [];
    if (selectedNodeId) {
      return eventLog.filter((item) => item.nodeId === selectedNodeId);
    }
    return eventLog;
  }, [eventLog, selectedNodeId, selectedPipeIds]);

  function getWorldPointer() {
    const stage = stageRef.current;
    if (!stage) return null;

    const p = stage.getPointerPosition();
    if (!p) return null;

    const currentScale = stage.scaleX() || 1;
    const currentPos = stage.position();

    return {
      x: (p.x - currentPos.x) / currentScale,
      y: (p.y - currentPos.y) / currentScale,
    };
  }

  function snap(v: number) {
    return Math.round(v / GRID) * GRID;
  }

  function snapPoint(p: { x: number; y: number }) {
    return { x: snap(p.x), y: snap(p.y) };
  }

  function orthoFromLast(last: { x: number; y: number }, cur: { x: number; y: number }) {
    const dx = Math.abs(cur.x - last.x);
    const dy = Math.abs(cur.y - last.y);
    if (dx >= dy) return { x: cur.x, y: last.y };
    return { x: last.x, y: cur.y };
  }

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
      setData(normalizeDiagramData(d.data));

      setSelectedIds([]);
      setSelectedPipeIds([]);
      setSelectedPipeVertex(null);

      setTool("select");
      setIsDrawingPipe(false);
      setDraftPipePoints(null);
      setIsSimulating(false);
      setEventLog([]);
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
        data,
      });
    } catch {
      setError("Не удалось сохранить схему.");
    } finally {
      setSaving(false);
    }
  }

  function exportDiagramToFile() {
    try {
      downloadDiagramJson({
        title: diagram?.title,
        data,
      });
    } catch {
      setError("Не удалось экспортировать схему.");
    }
  }

  async function handleImportDiagramFile(file: File) {
    try {
      const rawData = await readDiagramJsonFile(file);
      const nextData = normalizeDiagramData(rawData);

      setData(nextData);
      setSelectedIds([]);
      setSelectedPipeIds([]);
      setSelectedPipeVertex(null);
      setIsDrawingPipe(false);
      setDraftPipePoints(null);
      setIsSelecting(false);
      setSelectRect(null);
      setSelectStart(null);
      setTool("select");
      setIsSimulating(false);
      setEventLog([]);
      setError(null);
    } catch {
      setError("Не удалось импортировать файл. Проверь JSON.");
    }
  }

  useEffect(() => {
    if (!isSimulating) return;

    const timer = window.setInterval(() => {
      setData((prev) => {
        const next = simulateDiagramStep(prev);
        const events = buildSimulationEvents(prev.nodes, next.nodes);

        if (events.length > 0) {
          setEventLog((old) => [...events, ...old].slice(0, 50));
        }

        return next;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isSimulating]);

  function createNode(kind: NodeKind): NodeItem {
    if (kind === "pump") {
      return {
        id: makeId(),
        kind,
        status: "normal",
        x: 120,
        y: 120,
        width: 140,
        height: 80,
        name: "Насос",
        tag: "P-101",
        currentValue: "",
        unit: "",
      };
    }

    if (kind === "valve") {
      return {
        id: makeId(),
        kind,
        status: "normal",
        x: 120,
        y: 120,
        width: 100,
        height: 100,
        name: "Клапан",
        tag: "XV-101",
        currentValue: "",
        unit: "",
      };
    }

    if (kind === "tank") {
      return {
        id: makeId(),
        kind,
        status: "normal",
        x: 120,
        y: 120,
        width: 140,
        height: 140,
        name: "Ёмкость",
        tag: "TK-101",
        currentValue: "",
        unit: "",
      };
    }

    if (kind === "label") {
      return {
        id: makeId(),
        kind,
        status: "normal",
        x: 120,
        y: 120,
        width: 220,
        height: 60,
        name: "Текстовая подпись",
        tag: "",
        currentValue: "",
        unit: "",
      };
    }

    return {
      id: makeId(),
      kind: "equipment",
      status: "normal",
      x: 100,
      y: 100,
      width: 160,
      height: 80,
      name: "Оборудование",
      tag: "EQ-101",
      currentValue: "",
      unit: "",
    };
  }

  function addNode(kind: NodeKind) {
    const newNode = createNode(kind);

    setData((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
    }));

    setSelectedIds([newNode.id]);
    setSelectedPipeIds([]);
    setSelectedPipeVertex(null);
  }

  function deleteSelected() {
    if (selectedPipeIds.length > 0) {
      setData((prev) => ({
        ...prev,
        pipes: prev.pipes.filter((p) => !selectedPipeIds.includes(p.id)),
      }));
      setSelectedPipeIds([]);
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
    setSelectedPipeIds([]);
    setSelectedPipeVertex(null);
  }

  function updateSelectedField(
    field: "name" | "tag" | "currentValue" | "unit",
    value: string
  ) {
    const id0 = selectedIds[0];
    if (!id0) return;

    setData((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id0 ? { ...n, [field]: value } : n)),
    }));
  }

  function updateSelectedKind(kind: NodeKind) {
    const id0 = selectedIds[0];
    if (!id0) return;

    setData((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        if (n.id !== id0) return n;

        if (kind === "label") return { ...n, kind, width: 220, height: 60 };
        if (kind === "valve") return { ...n, kind, width: 100, height: 100 };
        if (kind === "tank") return { ...n, kind, width: 140, height: 140 };
        if (kind === "pump") return { ...n, kind, width: 140, height: 80 };

        return { ...n, kind, width: 160, height: 80 };
      }),
    }));
  }

  function updateSelectedStatus(status: NodeStatus) {
    const id0 = selectedIds[0];
    if (!id0) return;

    setData((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === id0 ? { ...n, status } : n)),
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

  function commitDraftPipe() {
    if (!draftPipePoints || draftPipePoints.length < 4) {
      setIsDrawingPipe(false);
      setDraftPipePoints(null);
      return;
    }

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
    setSelectedPipeIds([newPipe.id]);
    setSelectedPipeVertex(null);

    setIsDrawingPipe(false);
    setDraftPipePoints(null);
  }

  function movePipeByDelta(pipeId: string, dx: number, dy: number, startPoints?: number[]) {
    setData((prev) => ({
      ...prev,
      pipes: prev.pipes.map((p) => {
        if (p.id !== pipeId) return p;
        const pts = startPoints ?? p.points;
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

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping = tag === "input" || tag === "textarea" || tag === "select";
      if (isTyping) return;

      if (e.key === "Escape") {
        if (isDrawingPipe) {
          setIsDrawingPipe(false);
          setDraftPipePoints(null);
        }
        setSelectedPipeVertex(null);
        pipeDragStartRef.current = null;
        pipeVertexDragRef.current = null;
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
          setSelectedPipeIds([]);
          setSelectedPipeVertex(null);
        }
        return;
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNode, clipboard, selectedIds, selectedPipeIds, isDrawingPipe, draftPipePoints]);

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

  function handleMouseDown(e: KonvaEventObject<MouseEvent>) {
    if (e.evt.button === 1) {
      e.evt.preventDefault();
      const stage = stageRef.current;
      if (!stage) return;
      stage.draggable(true);
      stage.startDrag();
      return;
    }

    if (e.evt.button !== 0) return;

    const clickedOnEmpty = e.target === e.target.getStage();
    if (!clickedOnEmpty) return;

    setSelectedPipeVertex(null);

    if (tool === "select") {
      setSelectedIds([]);
      setSelectedPipeIds([]);

      const wp0 = getWorldPointer();
      if (!wp0) return;

      setIsSelecting(true);
      setSelectStart(wp0);
      setSelectRect({ x: wp0.x, y: wp0.y, width: 0, height: 0 });
      return;
    }

    setSelectedIds([]);
    setSelectedPipeIds([]);

    const wp = getWorldPointer();
    if (!wp) return;

    const p = snapPoint(wp);

    if (!isDrawingPipe) {
      setIsDrawingPipe(true);
      setDraftPipePoints([p.x, p.y, p.x, p.y]);
      return;
    }

    setDraftPipePoints((prev) => {
      if (!prev || prev.length < 2) return [p.x, p.y, p.x, p.y];

      const lastFixed = { x: prev[prev.length - 4], y: prev[prev.length - 3] };
      const ortho = orthoFromLast(lastFixed, p);

      const next = [...prev];
      next[next.length - 2] = ortho.x;
      next[next.length - 1] = ortho.y;
      next.push(ortho.x, ortho.y);
      return next;
    });
  }

  function handleMouseMove() {
    const wp = getWorldPointer();
    if (!wp) return;

    const snapped = snapPoint(wp);

    const vertexDrag = pipeVertexDragRef.current;
    if (vertexDrag) {
      const dx = snap(wp.x) - snap(vertexDrag.startPointer.x);
      const dy = snap(wp.y) - snap(vertexDrag.startPointer.y);
      movePipeVertex(vertexDrag.pipeId, vertexDrag.index, dx, dy, vertexDrag.startPoints);
      return;
    }

    const pipeDrag = pipeDragStartRef.current;
    if (pipeDrag) {
      const dx = snap(wp.x) - snap(pipeDrag.startPointer.x);
      const dy = snap(wp.y) - snap(pipeDrag.startPointer.y);
      movePipeByDelta(pipeDrag.pipeId, dx, dy, pipeDrag.startPoints);
      return;
    }

    if (isSelecting && selectStart) {
      const x = Math.min(selectStart.x, wp.x);
      const y = Math.min(selectStart.y, wp.y);
      const width = Math.abs(wp.x - selectStart.x);
      const height = Math.abs(wp.y - selectStart.y);

      setSelectRect({ x, y, width, height });
      return;
    }

    if (tool === "pipe" && isDrawingPipe && draftPipePoints) {
      if (draftPipePoints.length < 4) return;

      const lastFixed = {
        x: draftPipePoints[draftPipePoints.length - 4],
        y: draftPipePoints[draftPipePoints.length - 3],
      };
      const ortho = orthoFromLast(lastFixed, snapped);

      if (
        ortho.x === draftPipePoints[draftPipePoints.length - 2] &&
        ortho.y === draftPipePoints[draftPipePoints.length - 1]
      ) {
        return;
      }

      const next = [...draftPipePoints];
      next[next.length - 2] = ortho.x;
      next[next.length - 1] = ortho.y;
      setDraftPipePoints(next);
    }
  }

  function handleMouseUp() {
    const stage = stageRef.current;
    if (!stage) return;

    stage.draggable(false);
    pipeDragStartRef.current = null;
    pipeVertexDragRef.current = null;

    if (isSelecting && selectRect) {
      const r = selectRect;

      const pickedNodes = data.nodes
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

      const pickedPipes = data.pipes
        .filter((p) => {
          for (let i = 0; i < p.points.length; i += 2) {
            const x = p.points[i];
            const y = p.points[i + 1];
            if (
              x >= r.x &&
              x <= r.x + r.width &&
              y >= r.y &&
              y <= r.y + r.height
            ) {
              return true;
            }
          }
          return false;
        })
        .map((p) => p.id);

      setSelectedIds(pickedNodes);
      setSelectedPipeIds(pickedPipes);
    }

    setIsSelecting(false);
    setSelectStart(null);
    setSelectRect(null);
  }

  function handleDblClick(e: KonvaEventObject<MouseEvent>) {
    if (tool === "pipe" && isDrawingPipe) {
      e.evt.preventDefault();
      commitDraftPipe();
    }
  }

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
  }, [WORLD_W, WORLD_H]);

  function renderNodeShape(node: NodeItem, isSelected: boolean) {
    const colors = getStatusColors(node.status);
    const selectionStroke = isSelected ? "#2563eb" : colors.stroke;
    const selectionStrokeWidth = isSelected ? 3 : 1.5;

    const valueText =
      node.currentValue && node.currentValue.trim() !== ""
        ? `${node.currentValue}${node.unit ? " " + node.unit : ""}`
        : "";

    if (node.kind === "label") {
      return (
        <>
          <Text
            x={0}
            y={0}
            width={node.width}
            height={node.height}
            fontSize={20}
            fontStyle="bold"
            fill={selectionStroke}
            text={node.name}
          />
          {node.tag && node.tag.trim() !== "" && (
            <Text
              x={0}
              y={28}
              width={node.width}
              height={node.height}
              fontSize={12}
              fill="#6b7280"
              text={node.tag}
            />
          )}
        </>
      );
    }

    if (node.kind === "pump") {
      const midY = node.height / 2;
      const bodyW = node.width - 28;

      return (
        <>
          <Rect
            x={0}
            y={10}
            width={bodyW}
            height={node.height - 20}
            cornerRadius={12}
            fill={colors.fill}
            stroke={selectionStroke}
            strokeWidth={selectionStrokeWidth}
          />
          <Line
            points={[bodyW, midY - 20, node.width, midY, bodyW, midY + 20]}
            closed
            fill={colors.fill}
            stroke={selectionStroke}
            strokeWidth={selectionStrokeWidth}
          />
          <Circle
            x={14}
            y={14}
            radius={6}
            fill={colors.indicator}
            stroke="#111827"
            strokeWidth={1}
          />
          <Text
            x={12}
            y={22}
            width={bodyW - 24}
            fontSize={14}
            fontStyle="bold"
            fill="#111827"
            text={node.name}
          />
          {node.tag && (
            <Text
              x={12}
              y={42}
              width={bodyW - 24}
              fontSize={12}
              fill="#374151"
              text={node.tag}
            />
          )}
          {valueText && (
            <Text
              x={12}
              y={58}
              width={bodyW - 24}
              fontSize={12}
              fill="#1f2937"
              text={valueText}
            />
          )}
        </>
      );
    }

    if (node.kind === "valve") {
      const cx = node.width / 2;
      const cy = node.height / 2;

      return (
        <>
          <Line
            points={[cx, 0, node.width, cy, cx, node.height, 0, cy]}
            closed
            fill={colors.fill}
            stroke={selectionStroke}
            strokeWidth={selectionStrokeWidth}
          />
          <Circle
            x={12}
            y={12}
            radius={6}
            fill={colors.indicator}
            stroke="#111827"
            strokeWidth={1}
          />
          <Text
            x={10}
            y={cy - 16}
            width={node.width - 20}
            align="center"
            fontSize={12}
            fontStyle="bold"
            fill="#111827"
            text={node.tag && node.tag.trim() !== "" ? node.tag : node.name}
          />
          {valueText && (
            <Text
              x={10}
              y={cy + 4}
              width={node.width - 20}
              align="center"
              fontSize={11}
              fill="#374151"
              text={valueText}
            />
          )}
        </>
      );
    }

    if (node.kind === "tank") {
      return (
        <>
          <Rect
            x={10}
            y={10}
            width={node.width - 20}
            height={node.height - 20}
            cornerRadius={20}
            fill={colors.fill}
            stroke={selectionStroke}
            strokeWidth={selectionStrokeWidth}
          />
          <Circle
            x={18}
            y={18}
            radius={6}
            fill={colors.indicator}
            stroke="#111827"
            strokeWidth={1}
          />
          <Text
            x={20}
            y={24}
            width={node.width - 40}
            align="center"
            fontSize={14}
            fontStyle="bold"
            fill="#111827"
            text={node.name}
          />
          {node.tag && (
            <Text
              x={20}
              y={46}
              width={node.width - 40}
              align="center"
              fontSize={12}
              fill="#374151"
              text={node.tag}
            />
          )}
          {valueText && (
            <Text
              x={20}
              y={70}
              width={node.width - 40}
              align="center"
              fontSize={12}
              fill="#1f2937"
              text={valueText}
            />
          )}
        </>
      );
    }

    return (
      <>
        <Rect
          x={0}
          y={0}
          width={node.width}
          height={node.height}
          fill={colors.fill}
          stroke={selectionStroke}
          strokeWidth={selectionStrokeWidth}
          cornerRadius={10}
        />
        <Circle
          x={12}
          y={12}
          radius={6}
          fill={colors.indicator}
          stroke="#111827"
          strokeWidth={1}
        />
        <Text
          x={10}
          y={10}
          width={node.width - 20}
          fontSize={14}
          fontStyle="bold"
          fill="#111827"
          text={node.name}
        />
        {node.tag && node.tag.trim() !== "" && (
          <Text
            x={10}
            y={30}
            width={node.width - 20}
            fontSize={12}
            fill="#374151"
            text={node.tag}
          />
        )}
        {valueText && (
          <Text
            x={10}
            y={48}
            width={node.width - 20}
            fontSize={12}
            fill="#1f2937"
            text={valueText}
          />
        )}
      </>
    );
  }

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        display: "flex",
        flexDirection: "column",
        padding: 16,
        boxSizing: "border-box",
        overflow: "hidden",
      }}
    >
      <input
        ref={importFileRef}
        type="file"
        accept=".json,application/json"
        style={{ display: "none" }}
        onChange={async (e: React.ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          if (file) {
            await handleImportDiagramFile(file);
          }
          e.currentTarget.value = "";
        }}
      />

      <div
        style={{
          display: "flex",
          gap: 10,
          alignItems: "center",
          flexWrap: "wrap",
          marginBottom: 12,
        }}
      >
        <button onClick={() => navigate("/diagrams")}>← Назад</button>

        <div style={{ fontWeight: 700 }}>
          {diagram ? `Редактор: ${diagram.title}` : "Редактор"}
        </div>

        <button
          onClick={() => {
            setTool((t) => (t === "select" ? "pipe" : "select"));
            setSelectedPipeVertex(null);
            setSelectedPipeIds([]);
            setSelectedIds([]);
            setIsSelecting(false);
            setSelectRect(null);
            setSelectStart(null);
            setIsDrawingPipe(false);
            setDraftPipePoints(null);
            pipeDragStartRef.current = null;
            pipeVertexDragRef.current = null;
          }}
        >
          {tool === "pipe" ? "Труба: ВЫКЛ" : "Труба: ВКЛ"}
        </button>

        <button onClick={duplicateSelected} disabled={selectedIds.length === 0}>
          Копировать
        </button>

        <button
          onClick={deleteSelected}
          disabled={selectedIds.length === 0 && selectedPipeIds.length === 0}
        >
          Удалить
        </button>

        <button onClick={exportDiagramToFile} disabled={loading}>
          Экспорт JSON
        </button>

        <button onClick={() => importFileRef.current?.click()} disabled={loading}>
          Импорт JSON
        </button>

        <button
          onClick={() => {
            setEventLog(
              data.nodes.map((node) => ({
                id: makeId(),
                nodeId: node.id,
                time: new Date().toLocaleTimeString(),
                message: `${
                  node.tag && node.tag.trim() !== "" ? node.tag : node.name
                }: симуляция запущена`,
                level: "info" as const,
              }))
            );
            setIsSimulating(true);
          }}
          disabled={isSimulating || loading}
        >
          Старт симуляции
        </button>

        <button onClick={() => setIsSimulating(false)} disabled={!isSimulating}>
          Стоп симуляции
        </button>

        <button onClick={() => setEventLog([])} disabled={eventLog.length === 0}>
          Очистить журнал
        </button>

        <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: isSimulating ? "#15803d" : "#6b7280",
            }}
          >
            {isSimulating ? "● Симуляция активна" : "● Симуляция остановлена"}
          </div>

          <button onClick={saveDiagram} disabled={saving || loading}>
            {saving ? "Сохраняю..." : "Сохранить"}
          </button>
        </div>
      </div>

      {error && <div style={{ marginBottom: 10, color: "red" }}>{error}</div>}
      {loading && <div style={{ marginBottom: 10 }}>Загрузка...</div>}

      {!loading && (
        <div
          style={{
            display: "flex",
            gap: 12,
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: 220,
              border: "1px solid #ccc",
              borderRadius: 8,
              padding: 12,
              overflowY: "auto",
              flexShrink: 0,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Библиотека элементов</div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button onClick={() => addNode("equipment")}>Добавить оборудование</button>
              <button onClick={() => addNode("pump")}>Добавить насос</button>
              <button onClick={() => addNode("valve")}>Добавить клапан</button>
              <button onClick={() => addNode("tank")}>Добавить ёмкость</button>
              <button onClick={() => addNode("label")}>Добавить текст</button>
            </div>

            <div style={{ marginTop: 16, fontSize: 12, opacity: 0.7, lineHeight: 1.45 }}>
              Здесь будет библиотека графических элементов мнемосхемы.
              <br />
              Позже сюда можно добавить датчики, индикаторы, поля значений и аварийные лампы.
            </div>
          </div>

          <div
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              border: "1px solid #ccc",
              borderRadius: 8,
              overflow: "hidden",
              background: "#fff",
              display: "flex",
              alignItems: "stretch",
              justifyContent: "stretch",
            }}
          >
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
              onDragMove={() => {
                const stage = stageRef.current;
                if (!stage) return;
                setStagePos(stage.position());
              }}
              onDragEnd={() => {
                const stage = stageRef.current;
                if (!stage) return;
                setStagePos(stage.position());
              }}
            >
              <Layer>
                <Rect
                  x={0}
                  y={0}
                  width={WORLD_W}
                  height={WORLD_H}
                  fill="white"
                  listening={false}
                />

                {gridLines}

                {data.pipes.map((p) => {
                  const isSel = selectedPipeIds.includes(p.id);
                  return (
                    <Line
                      key={p.id}
                      points={p.points}
                      stroke={isSel ? "#2563eb" : "#777"}
                      strokeWidth={isSel ? p.strokeWidth + 1 : p.strokeWidth}
                      lineCap="round"
                      lineJoin="round"
                      dash={p.dashed ? [10, 8] : undefined}
                      hitStrokeWidth={Math.max(16, p.strokeWidth + 10)}
                      onClick={(e) => {
                        e.cancelBubble = true;
                        setSelectedPipeIds([p.id]);
                        setSelectedPipeVertex(null);
                        setSelectedIds([]);
                      }}
                      onMouseDown={(e) => {
                        if (tool !== "select") return;
                        if (e.evt.button !== 0) return;

                        e.cancelBubble = true;

                        const wp = getWorldPointer();
                        if (!wp) return;

                        if (!selectedPipeIds.includes(p.id)) {
                          setSelectedPipeIds([p.id]);
                          setSelectedPipeVertex(null);
                          setSelectedIds([]);
                        }

                        pipeDragStartRef.current = {
                          pipeId: p.id,
                          startPoints: [...p.points],
                          startPointer: wp,
                        };
                      }}
                    />
                  );
                })}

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

                          setSelectedPipeIds([selectedPipe.id]);
                          setSelectedPipeVertex({ pipeId: selectedPipe.id, index: i });
                          setSelectedIds([]);

                          pipeVertexDragRef.current = {
                            pipeId: selectedPipe.id,
                            index: i,
                            startPoints: [...selectedPipe.points],
                            startPointer: wp,
                          };
                        }}
                      />
                    );
                  })}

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

                        if (tool === "pipe") return;

                        const add = e.evt.shiftKey;
                        setSelectedPipeIds([]);
                        setSelectedPipeVertex(null);

                        if (!add) {
                          setSelectedIds([node.id]);
                        } else {
                          setSelectedIds((prev) =>
                            prev.includes(node.id) ? prev : [...prev, node.id]
                          );
                        }
                      }}
                      onTap={() => {
                        if (tool === "pipe") return;
                        if (!selectedIds.includes(node.id)) setSelectedIds([node.id]);
                      }}
                      onDragStart={(e) => {
                        if (tool !== "select") return;

                        setSelectedPipeIds([]);
                        setSelectedPipeVertex(null);

                        if (!selectedIds.includes(node.id)) {
                          setSelectedIds([node.id]);
                          isGroupDragRef.current = false;
                          return;
                        }

                        if (selectedIds.length > 1 || selectedPipeIds.length > 0) {
                          isGroupDragRef.current = true;

                          const map: Record<string, { x: number; y: number }> = {};
                          data.nodes.forEach((n) => {
                            if (selectedIds.includes(n.id)) map[n.id] = { x: n.x, y: n.y };
                          });
                          dragStartPositionsRef.current = map;

                          const pipeMap: Record<string, number[]> = {};
                          data.pipes.forEach((p) => {
                            if (selectedPipeIds.includes(p.id)) {
                              pipeMap[p.id] = [...p.points];
                            }
                          });
                          pipeDragGroupStartRef.current = pipeMap;

                          const wp = getWorldPointer();
                          if (wp) {
                            dragStartPointerRef.current = { x: wp.x, y: wp.y };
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

                        const startP = dragStartPointerRef.current;
                        const worldNow = getWorldPointer();
                        if (!worldNow || !startP) return;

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
                          pipes: prev.pipes.map((p) =>
                            selectedPipeIds.includes(p.id) && pipeDragGroupStartRef.current[p.id]
                              ? {
                                  ...p,
                                  points: pipeDragGroupStartRef.current[p.id].map((v, i) =>
                                    i % 2 === 0 ? v + dx : v + dy
                                  ),
                                }
                              : p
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
                        pipeDragGroupStartRef.current = {};
                      }}
                    >
                      {renderNodeShape(node, isSelected)}
                    </Group>
                  );
                })}
              </Layer>
            </Stage>
          </div>

          <div
            style={{
              width: 420,
              minWidth: 420,
              border: "1px solid #ccc",
              borderRadius: 8,
              padding: 12,
              overflowY: "auto",
              overflowX: "hidden",
              flexShrink: 0,
              boxSizing: "border-box",
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Свойства</div>

            {selectedPipeIds.length > 0 && selectedPipe && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 12, opacity: 0.7 }}>
                  Выбрана труба: <b>{selectedPipe.id}</b>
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
                          p.id === selectedPipe.id ? { ...p, strokeWidth: w } : p
                        ),
                      }));
                    }}
                    style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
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
                          p.id === selectedPipe.id ? { ...p, dashed: v } : p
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

            {selectedPipeIds.length === 0 && !selectedNode && (
              <div style={{ fontSize: 14, opacity: 0.75 }}>
                Выбери элемент или трубу.
              </div>
            )}

            {selectedPipeIds.length === 0 && selectedNode && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>Тип</div>
                  <select
                    value={selectedNode.kind}
                    onChange={(e) => updateSelectedKind(e.target.value as NodeKind)}
                    style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                  >
                    <option value="equipment">Оборудование</option>
                    <option value="pump">Насос</option>
                    <option value="valve">Клапан</option>
                    <option value="tank">Ёмкость</option>
                    <option value="label">Текст</option>
                  </select>
                </div>

                <div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>Состояние</div>
                  <select
                    value={selectedNode.status}
                    onChange={(e) => updateSelectedStatus(e.target.value as NodeStatus)}
                    style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                  >
                    <option value="normal">normal</option>
                    <option value="warning">warning</option>
                    <option value="alarm">alarm</option>
                  </select>
                </div>

                <div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>Название</div>
                  <input
                    value={selectedNode.name}
                    onChange={(e) => updateSelectedField("name", e.target.value)}
                    style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                  />
                </div>

                <div>
                  <div style={{ fontSize: 12, opacity: 0.7 }}>Тег</div>
                  <input
                    value={selectedNode.tag ?? ""}
                    onChange={(e) => updateSelectedField("tag", e.target.value)}
                    style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                  />
                </div>

                <div style={{ display: "flex", gap: 8, width: "100%" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>Значение</div>
                    <input
                      value={selectedNode.currentValue ?? ""}
                      onChange={(e) => updateSelectedField("currentValue", e.target.value)}
                      style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                    />
                  </div>

                  <div style={{ width: 100, flexShrink: 0 }}>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>Ед.</div>
                    <input
                      value={selectedNode.unit ?? ""}
                      onChange={(e) => updateSelectedField("unit", e.target.value)}
                      style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", gap: 8, width: "100%" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>X</div>
                    <input
                      type="number"
                      value={Math.round(selectedNode.x)}
                      onChange={(e) => updateSelectedXY("x", Number(e.target.value))}
                      style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                    />
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>Y</div>
                    <input
                      type="number"
                      value={Math.round(selectedNode.y)}
                      onChange={(e) => updateSelectedXY("y", Number(e.target.value))}
                      style={{ width: "100%", padding: 8, boxSizing: "border-box" }}
                    />
                  </div>
                </div>

                <div style={{ fontSize: 12, opacity: 0.7 }}>
                  Тип: <b>{getKindLabel(selectedNode.kind)}</b>
                </div>
              </div>
            )}

            {selectedIds.length > 1 && (
              <div style={{ marginTop: 12, fontSize: 12, opacity: 0.7 }}>
                Выделено элементов: <b>{selectedIds.length}</b>
              </div>
            )}

            <div style={{ marginTop: 18 }}>
              <div style={{ fontWeight: 700, marginBottom: 10 }}>
                {selectedNode
                  ? `Журнал: ${
                      selectedNode.tag && selectedNode.tag.trim() !== ""
                        ? selectedNode.tag
                        : selectedNode.name
                    }`
                  : selectedPipeIds.length > 0
                  ? "Журнал событий"
                  : "Журнал событий"}
              </div>

              <div style={{ fontSize: 12, color: "#9ca3af", marginBottom: 8 }}>
                selectedNodeId: {selectedNodeId ?? "null"}
              </div>

              {visibleEventLog.length === 0 ? (
                <div style={{ fontSize: 12, color: "#9ca3af" }}>
                  {selectedNode
                    ? "Для выбранного элемента пока не было изменений состояния."
                    : selectedPipeIds.length > 0
                    ? "Для трубы журнал не ведётся."
                    : "Событий пока нет."}
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    maxHeight: 260,
                    overflowY: "auto",
                    border: "1px solid #4b5563",
                    borderRadius: 8,
                    padding: 8,
                    background: "#1f2937",
                  }}
                >
                  {visibleEventLog.map((item) => {
                    const bg =
                      item.level === "alarm"
                        ? "#7f1d1d"
                        : item.level === "warning"
                        ? "#78350f"
                        : "#374151";

                    const border =
                      item.level === "alarm"
                        ? "#ef4444"
                        : item.level === "warning"
                        ? "#f59e0b"
                        : "#6b7280";

                    return (
                      <div
                        key={item.id}
                        style={{
                          border: `1px solid ${border}`,
                          borderRadius: 6,
                          padding: 8,
                          background: bg,
                          color: "#f9fafb",
                        }}
                      >
                        <div
                          style={{
                            fontSize: 11,
                            color: "#d1d5db",
                            marginBottom: 4,
                            fontWeight: 600,
                          }}
                        >
                          {item.time}
                        </div>

                        <div
                          style={{
                            fontSize: 13,
                            color: "#ffffff",
                            fontWeight: 500,
                            lineHeight: 1.4,
                          }}
                        >
                          {item.message}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}