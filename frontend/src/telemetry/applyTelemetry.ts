export type TelemetryMap = Record<string, { value: number }>;

export function applyTelemetryToNodes(nodes: any[], telemetry: TelemetryMap) {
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