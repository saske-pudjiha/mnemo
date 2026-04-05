import { api } from "../api";

export async function fetchTelemetry() {
  const res = await api.get("/telemetry/");
  return res.data;
}

export async function fetchTelemetryHistory(tag?: string, limit = 100) {
  const params: Record<string, string | number> = { limit };
  if (tag) params.tag = tag;

  const res = await api.get("/telemetry/history/", { params });
  return res.data;
}