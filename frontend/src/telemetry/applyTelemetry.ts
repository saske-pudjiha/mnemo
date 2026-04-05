export type TelemetryMap = Record<string, { value: number; timestamp?: string }>;

export type TelemetryNodeStatus = "normal" | "warning" | "alarm";

export type TelemetryNodeItem = {
  id: string;
  tag?: string;
  currentValue?: string;
  status: TelemetryNodeStatus;
};

export function applyTelemetryToNodes<T extends TelemetryNodeItem>(
  nodes: T[],
  telemetry: TelemetryMap
): T[] {
  return nodes.map((node) => {
    if (!node.tag) return node;

    const signal = telemetry[node.tag];
    if (!signal) return node;

    const value = signal.value;

    return {
      ...node,
      currentValue: String(value),
      status:
        value >= 50 ? "alarm" :
        value >= 30 ? "warning" :
        "normal",
    };
  });
}