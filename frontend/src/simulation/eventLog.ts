export type EventLogItem = {
  id: string;
  nodeId: string;
  time: string;
  message: string;
  level: "info" | "warning" | "alarm";
};

export type EventNodeStatus = "normal" | "warning" | "alarm";

export type EventNodeItem = {
  id: string;
  kind: "equipment" | "pump" | "valve" | "tank" | "label";
  name: string;
  tag?: string;
  currentValue?: string;
  unit?: string;
  status: EventNodeStatus;
};

function makeEventId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "evt_" + Math.random().toString(16).slice(2);
}

function nowTime() {
  return new Date().toLocaleTimeString();
}

function nodeLabel(node: EventNodeItem) {
  return node.tag && node.tag.trim() !== "" ? node.tag : node.name;
}

export function buildSimulationEvents(
  prevNodes: EventNodeItem[],
  nextNodes: EventNodeItem[]
): EventLogItem[] {
  const result: EventLogItem[] = [];

  const prevMap = new Map(prevNodes.map((n) => [n.id, n]));

  for (const next of nextNodes) {
    const prev = prevMap.get(next.id);
    if (!prev) continue;

    const label = nodeLabel(next);

    if (prev.status !== next.status) {
      if (next.status === "alarm") {
        result.push({
          id: makeEventId(),
          nodeId: next.id,
          time: nowTime(),
          message: `${label}: аварийное состояние`,
          level: "alarm",
      });
      } else if (next.status === "warning") {
        result.push({
  id: makeEventId(),
  nodeId: next.id,
  time: nowTime(),
  message: `${label}: предупреждение`,
  level: "warning",
});
      } else if (prev.status !== "normal" && next.status === "normal") {
        result.push({
  id: makeEventId(),
  nodeId: next.id,
  time: nowTime(),
  message: `${label}: возврат в норму`,
  level: "info",
});
      }
    }

    if (next.kind === "valve" && prev.currentValue !== next.currentValue && next.currentValue) {
  result.push({
    id: makeEventId(),
    nodeId: next.id,
    time: nowTime(),
    message: `${label}: ${next.currentValue}`,
    level: "info",
  });
}
  }

  return result;
}