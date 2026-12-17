export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(path, {
    credentials: "same-origin",
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) {
    if (res.status === 401 && path.startsWith("/api/admin") && !path.endsWith("/login") && location.pathname !== "/admin/login") {
      location.href = "/admin/login";
    }
    throw new ApiError((data && typeof data === "object" && "error" in data ? String(data.error) : null) ?? `Erro ${res.status}`, res.status);
  }
  return data as T;
}
