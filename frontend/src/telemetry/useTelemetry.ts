import { useEffect, useRef } from "react";
import { fetchTelemetry } from "./telemetryApi";
import { applyTelemetryToNodes } from "./applyTelemetry";

type NodeItem = {
  id: string;
  name: string;
  tag?: string;
};

type DiagramData = {
  meta: { version: number };
  nodes: NodeItem[];
  pipes: any[];
};

type TelemetryLogItem = {
  id: string;
  nodeId: string;
  tag: string;
  time: string;
  message: string;
  level: "info" | "warning" | "alarm";
};

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "tlm_" + Math.random().toString(16).slice(2);
}

function getLevel(value: number): "info" | "warning" | "alarm" {
  if (value >= 50) return "alarm";
  if (value >= 30) return "warning";
  return "info";
}

export function useTelemetry(
  enabled: boolean,
  setData: React.Dispatch<React.SetStateAction<DiagramData>>,
  setTelemetryLog: React.Dispatch<React.SetStateAction<TelemetryLogItem[]>>
) {
  const prevTelemetryRef = useRef<Record<string, { value: number }>>({});

  useEffect(() => {
    if (!enabled) return;

    const load = async () => {
      try {
        const telemetry = await fetchTelemetry();

        setData((prev) => {
          const nextNodes = applyTelemetryToNodes(prev.nodes ?? [], telemetry);
          const nextLogs: TelemetryLogItem[] = [];

          for (const node of prev.nodes ?? []) {
            if (!node.tag) continue;

            const currentSignal = telemetry[node.tag];
            if (!currentSignal) continue;

            const prevSignal = prevTelemetryRef.current[node.tag];

            if (!prevSignal || prevSignal.value !== currentSignal.value) {
              nextLogs.push({
                id: makeId(),
                nodeId: node.id,
                tag: node.tag,
                time: new Date().toLocaleTimeString(),
                message: `${node.tag}: новое значение ${currentSignal.value}`,
                level: getLevel(currentSignal.value),
              });
            }
          }

          if (nextLogs.length > 0) {
            setTelemetryLog((old) => [...nextLogs, ...old].slice(0, 200));
          }

          prevTelemetryRef.current = telemetry;

          return {
            ...prev,
            nodes: nextNodes,
          };
        });
      } catch (e) {
        console.error("Telemetry error", e);
      }
    };

    load();
    const interval = setInterval(load, 2000);

    return () => clearInterval(interval);
  }, [enabled, setData, setTelemetryLog]);
}