type DiagramFilePayload<TData> = {
  title: string;
  exported_at: string;
  data: TData;
};

export function downloadDiagramJson<TData>(params: {
  title?: string;
  data: TData;
}) {
  const safeTitle =
    params.title && params.title.trim() !== ""
      ? params.title.trim().replace(/[\\/:*?"<>|]+/g, "_")
      : "diagram";

  const payload: DiagramFilePayload<TData> = {
    title: params.title?.trim() || "Без названия",
    exported_at: new Date().toISOString(),
    data: params.data,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeTitle}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  URL.revokeObjectURL(url);
}

export async function readDiagramJsonFile<TData = unknown>(
  file: File
): Promise<TData | unknown> {
  const text = await file.text();
  const parsed = JSON.parse(text) as { data?: unknown } | unknown;

  if (parsed && typeof parsed === "object" && "data" in parsed) {
    return (parsed as { data?: unknown }).data;
  }

  return parsed;
}