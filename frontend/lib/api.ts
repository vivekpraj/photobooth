import type { DesignConfig } from "./designConfig";

export type RoomStatus =
  | "created"
  | "waiting"
  | "connecting"
  | "ready"
  | "capturing"
  | "completed"
  | "expired";

export type ParticipantRole = "host" | "guest";

export interface CreateRoomResponse {
  room_id: string;
  invite_url: string;
  status: RoomStatus;
  role: "host";
  session_id: string;
  design: DesignConfig;
  created_at: number;
  expires_at: number;
}

export interface RoomDetailResponse {
  room_id: string;
  status: RoomStatus;
  occupancy: number;
  max_participants: number;
  participants: {
    host: boolean;
    guest: boolean;
  };
  design: DesignConfig;
  capture_count: number;
  capture_status: "idle" | "scheduled" | "transferring";
  created_at: number;
  expires_at: number;
}

export interface JoinRoomResponse {
  room_id: string;
  role: ParticipantRole;
  session_id: string;
  status: RoomStatus;
  design: DesignConfig;
  capture_count: number;
  expires_at: number;
}

export interface IceServersResponse {
  ice_servers: RTCIceServer[];
}

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return "http://localhost:8000";
}

export function getWsBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const apiBase = getApiBaseUrl();
  if (apiBase.startsWith("https://")) {
    return apiBase.replace("https://", "wss://");
  }
  return apiBase.replace("http://", "ws://");
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    let code = "api_error";
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
      else if (typeof body?.detail?.detail === "string") {
        detail = body.detail.detail;
        code = body.detail.code ?? code;
      }
      if (typeof body?.code === "string") code = body.code;
    } catch {
      // ignore parse errors
    }
    const err = new Error(detail) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = code;
    throw err;
  }
  return (await res.json()) as T;
}

export async function createRoom(
  design?: Partial<DesignConfig>
): Promise<CreateRoomResponse> {
  const res = await fetch(`${getApiBaseUrl()}/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(design ? { design } : {}),
  });
  return handleJson<CreateRoomResponse>(res);
}

export async function getRoom(roomId: string): Promise<RoomDetailResponse> {
  const res = await fetch(`${getApiBaseUrl()}/rooms/${encodeURIComponent(roomId)}`, {
    cache: "no-store",
  });
  return handleJson<RoomDetailResponse>(res);
}

export async function joinRoom(
  roomId: string,
  sessionId?: string | null
): Promise<JoinRoomResponse> {
  const res = await fetch(
    `${getApiBaseUrl()}/rooms/${encodeURIComponent(roomId)}/join`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sessionId ? { session_id: sessionId } : {}),
    }
  );
  return handleJson<JoinRoomResponse>(res);
}

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/ice-servers`, {
      cache: "no-store",
    });
    const data = await handleJson<IceServersResponse>(res);
    if (Array.isArray(data.ice_servers) && data.ice_servers.length > 0) {
      return data.ice_servers;
    }
  } catch {
    // Fall back to default STUN if endpoint is unreachable
  }
  return [{ urls: "stun:stun.l.google.com:19302" }];
}
