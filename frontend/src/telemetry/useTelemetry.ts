import { useEffect } from "react";
import { fetchTelemetry } from "./telemetryApi";
import { applyTelemetryToNodes } from "./applyTelemetry";

export function useTelemetry(setData: any) {
  useEffect(() => {
    const load = async () => {
      try {
        const telemetry = await fetchTelemetry();
        console.log("telemetry:", telemetry);

        setData((prev: any) => ({
          ...prev,
          nodes: applyTelemetryToNodes(prev.nodes ?? [], telemetry),
        }));
      } catch (e) {
        console.error("Telemetry error", e);
      }
    };

    load();
    const interval = setInterval(load, 2000);

    return () => clearInterval(interval);
  }, [setData]);
}