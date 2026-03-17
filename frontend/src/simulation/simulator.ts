export type SimNodeKind = "equipment" | "pump" | "valve" | "tank" | "label";
export type SimNodeStatus = "normal" | "warning" | "alarm";

export type SimNodeItem = {
  id: string;
  kind: SimNodeKind;
  status: SimNodeStatus;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  tag?: string;
  currentValue?: string;
  unit?: string;
};

export type SimPipeItem = {
  id: string;
  points: number[];
  strokeWidth: number;
  dashed?: boolean;
};

export type SimDiagramData = {
  meta: { version: number };
  nodes: SimNodeItem[];
  pipes: SimPipeItem[];
};

function rand(min: number, max: number) {
  return Math.random() * (max - min) + min;
}

function chance(p: number) {
  return Math.random() < p;
}

function formatNumber(value: number, digits = 1) {
  return value.toFixed(digits);
}

function simulatePump(node: SimNodeItem): SimNodeItem {
  const flow = rand(40, 120);
  let status: SimNodeStatus = "normal";

  if (flow < 50 || flow > 110) status = "warning";
  if (flow < 45 || flow > 118 || chance(0.03)) status = "alarm";

  return {
    ...node,
    currentValue: formatNumber(flow, 1),
    unit: node.unit && node.unit.trim() !== "" ? node.unit : "м³/ч",
    status,
  };
}

function simulateTank(node: SimNodeItem): SimNodeItem {
  const level = rand(5, 100);
  let status: SimNodeStatus = "normal";

  if (level < 20 || level > 85) status = "warning";
  if (level < 10 || level > 95 || chance(0.03)) status = "alarm";

  return {
    ...node,
    currentValue: formatNumber(level, 0),
    unit: node.unit && node.unit.trim() !== "" ? node.unit : "%",
    status,
  };
}

function simulateValve(node: SimNodeItem): SimNodeItem {
  const open = chance(0.5);
  let status: SimNodeStatus = "normal";

  if (chance(0.08)) status = "warning";
  if (chance(0.03)) status = "alarm";

  return {
    ...node,
    currentValue: open ? "OPEN" : "CLOSED",
    unit: "",
    status,
  };
}

function simulateEquipment(node: SimNodeItem): SimNodeItem {
  const pressure = rand(1.5, 8.5);
  let status: SimNodeStatus = "normal";

  if (pressure < 2.2 || pressure > 7.5) status = "warning";
  if (pressure < 1.8 || pressure > 8.0 || chance(0.02)) status = "alarm";

  return {
    ...node,
    currentValue: formatNumber(pressure, 1),
    unit: node.unit && node.unit.trim() !== "" ? node.unit : "бар",
    status,
  };
}

function simulateLabel(node: SimNodeItem): SimNodeItem {
  return node;
}

export function simulateNode(node: SimNodeItem): SimNodeItem {
  switch (node.kind) {
    case "pump":
      return simulatePump(node);
    case "tank":
      return simulateTank(node);
    case "valve":
      return simulateValve(node);
    case "label":
      return simulateLabel(node);
    case "equipment":
    default:
      return simulateEquipment(node);
  }
}

export function simulateDiagramStep(data: SimDiagramData): SimDiagramData {
  return {
    ...data,
    nodes: data.nodes.map(simulateNode),
  };
}