import { getWsBaseUrl, type ParticipantRole, type RoomStatus } from "./api";
import type { DesignConfig } from "./designConfig";

export type InboundWsEvent =
  | {
      type: "clock_sync_pong";
      client_sent_at: number;
      server_time: number;
    }
  | {
      type: "participant_joined";
      role: ParticipantRole;
      status: RoomStatus;
    }
  | {
      type: "participant_ready";
      role: ParticipantRole;
      status: RoomStatus;
    }
  | {
      type: "participant_disconnected";
      role: ParticipantRole;
      status: RoomStatus;
      reason?: string;
    }
  | {
      type: "offer" | "answer";
      from: ParticipantRole;
      sdp?: RTCSessionDescriptionInit;
      payload?: RTCSessionDescriptionInit;
    }
  | {
      type: "ice_candidate";
      from: ParticipantRole;
      candidate?: RTCIceCandidateInit;
      payload?: RTCIceCandidateInit;
    }
  | {
      type: "design_updated";
      design: DesignConfig;
      updated_by: ParticipantRole;
    }
  | {
      type: "capture_scheduled";
      capture_number: number;
      capture_at: number;
      server_time: number;
      requested_by: ParticipantRole;
    }
  | {
      type: "capture_complete";
      capture_number: number;
      capture_count: number;
      status: RoomStatus;
    }
  | {
      type: "retake_request";
      status: RoomStatus;
      capture_count: number;
      capture_status: string;
      requested_by: ParticipantRole;
    }
  | {
      type: "error";
      code: string;
      detail: string;
    };

export class DualBoothSocket {
  private ws: WebSocket | null = null;
  private closedByClient = false;

  constructor(
    private readonly roomId: string,
    private readonly role: ParticipantRole,
    private readonly sessionId: string,
    private readonly handlers: {
      onOpen?: () => void;
      onEvent: (event: InboundWsEvent) => void;
      onClose?: (event: CloseEvent) => void;
      onError?: () => void;
    }
  ) {}

  connect(): void {
    this.closedByClient = false;
    const url = `${getWsBaseUrl()}/ws/${encodeURIComponent(this.roomId)}?role=${encodeURIComponent(
      this.role
    )}&session_id=${encodeURIComponent(this.sessionId)}`;

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.handlers.onOpen?.();
    };

    ws.onmessage = (msg) => {
      if (typeof msg.data !== "string") return;
      try {
        const parsed = JSON.parse(msg.data) as InboundWsEvent;
        if (parsed && typeof parsed.type === "string") {
          this.handlers.onEvent(parsed);
        }
      } catch {
        // Ignore malformed JSON
      }
    };

    ws.onerror = () => {
      this.handlers.onError?.();
    };

    ws.onclose = (ev) => {
      if (!this.closedByClient) {
        this.handlers.onClose?.(ev);
      }
    };
  }

  send(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  sendClockSyncPing(): boolean {
    return this.send({ type: "clock_sync_ping", client_sent_at: Date.now() });
  }

  sendParticipantReady(): boolean {
    return this.send({ type: "participant_ready" });
  }

  sendOffer(sdp: RTCSessionDescriptionInit): boolean {
    return this.send({ type: "offer", sdp });
  }

  sendAnswer(sdp: RTCSessionDescriptionInit): boolean {
    return this.send({ type: "answer", sdp });
  }

  sendIceCandidate(candidate: RTCIceCandidateInit): boolean {
    return this.send({ type: "ice_candidate", candidate });
  }

  sendDesignUpdate(design: Partial<DesignConfig>): boolean {
    return this.send({ type: "design_updated", design });
  }

  sendCaptureRequest(captureNumber: number): boolean {
    return this.send({ type: "capture_request", capture_number: captureNumber });
  }

  sendCaptureComplete(captureNumber: number): boolean {
    return this.send({ type: "capture_complete", capture_number: captureNumber });
  }

  sendRetakeRequest(): boolean {
    return this.send({ type: "retake_request" });
  }

  close(): void {
    this.closedByClient = true;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
