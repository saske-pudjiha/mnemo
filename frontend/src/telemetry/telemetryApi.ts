import { api } from "../api";

export async function fetchTelemetry() {
  const res = await api.get("/telemetry/");
  return res.data;
}