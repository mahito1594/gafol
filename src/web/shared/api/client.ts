/** HTTP and SSE access to the local gafol server (same origin). */
import type { BoardSnapshot, GateResult, SubmittedResponse } from "./types.ts";

export type ApiError = { readonly kind: string; readonly message: string };

export type ApiResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly status: number; readonly error: ApiError; readonly gate?: GateResult };

const post = async (url: string, body: unknown): Promise<ApiResult<BoardSnapshot>> => {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    return { ok: false, status: 0, error: { kind: "network_error", message: (e as Error).message } };
  }
  const json = (await res.json().catch(() => null)) as
    | (BoardSnapshot & { error?: ApiError; gate?: GateResult })
    | null;
  if (res.ok && json) return { ok: true, value: json };
  return {
    ok: false,
    status: res.status,
    error: json?.error ?? { kind: "http_error", message: `HTTP ${res.status}` },
    ...(json?.gate ? { gate: json.gate } : {}),
  };
};

export const api = {
  submit: (responses: readonly SubmittedResponse[]) => post("/api/submit", { responses }),
  release: () => post("/api/release", {}),
  close: (deferOpen: boolean) => post("/api/close", { defer_open: deferOpen }),
};

/**
 * Subscribe to live snapshots. EventSource reconnects by itself; `onStatus`
 * reports whether the stream is currently connected.
 */
export const subscribeBoard = (
  onSnapshot: (s: BoardSnapshot) => void,
  onStatus: (connected: boolean) => void,
): (() => void) => {
  const source = new EventSource("/api/events");
  source.addEventListener("state", (e) => onSnapshot(JSON.parse((e as MessageEvent<string>).data) as BoardSnapshot));
  source.addEventListener("open", () => onStatus(true));
  source.addEventListener("error", () => onStatus(false));
  return () => source.close();
};
