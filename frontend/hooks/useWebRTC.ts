"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchIceServers, type ParticipantRole } from "@/lib/api";
import {
  ChunkReassembler,
  encodeFrameChunks,
  type ChunkAck,
} from "@/lib/chunkTransfer";
import type { DualBoothSocket } from "@/lib/websocket";

export type WebRTCConnectionState =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "failed";

export function useWebRTC(params: {
  role: ParticipantRole | null;
  localStream: MediaStream | null;
  socketRef: React.MutableRefObject<DualBoothSocket | null>;
  onRemoteFrame: (captureNumber: number, blob: Blob) => void;
  onPeerAck?: (captureNumber: number) => void;
}) {
  const { role, localStream, socketRef, onRemoteFrame, onPeerAck } = params;
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] =
    useState<WebRTCConnectionState>("idle");
  const [dataChannelOpen, setDataChannelOpen] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const reassemblerRef = useRef<ChunkReassembler>(new ChunkReassembler());
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const onRemoteFrameRef = useRef(onRemoteFrame);
  const onPeerAckRef = useRef(onPeerAck);

  onRemoteFrameRef.current = onRemoteFrame;
  onPeerAckRef.current = onPeerAck;

  const setupDataChannel = useCallback((dc: RTCDataChannel) => {
    dc.binaryType = "arraybuffer";
    dcRef.current = dc;

    dc.onopen = () => {
      setDataChannelOpen(true);
    };

    dc.onclose = () => {
      setDataChannelOpen(false);
    };

    dc.onmessage = (event) => {
      if (typeof event.data === "string") {
        try {
          const msg = JSON.parse(event.data) as ChunkAck;
          if (msg.kind === "image_received") {
            onPeerAckRef.current?.(msg.captureNumber);
          }
        } catch {
          // ignore
        }
        return;
      }

      if (event.data instanceof ArrayBuffer) {
        try {
          const completed = reassemblerRef.current.push(event.data);
          if (completed) {
            dc.send(
              JSON.stringify({
                kind: "image_received",
                captureNumber: completed.captureNumber,
              } satisfies ChunkAck)
            );
            onRemoteFrameRef.current(completed.captureNumber, completed.blob);
          }
        } catch {
          // ignore malformed packet
        }
      }
    };
  }, []);

  const ensurePeerConnection = useCallback(async () => {
    if (pcRef.current) return pcRef.current;

    setConnectionState("connecting");
    const iceServers = await fetchIceServers();
    const pc = new RTCPeerConnection({ iceServers });
    pcRef.current = pc;

    if (localStream) {
      localStream.getTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });
    }

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (stream) {
        setRemoteStream(stream);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current?.sendIceCandidate(event.candidate.toJSON());
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "connected") {
        setConnectionState("connected");
      } else if (state === "connecting" || state === "new") {
        setConnectionState("connecting");
      } else if (state === "disconnected") {
        setConnectionState("reconnecting");
      } else if (state === "failed" || state === "closed") {
        setConnectionState("failed");
      }
    };

    pc.ondatachannel = (event) => {
      setupDataChannel(event.channel);
    };

    if (role === "host") {
      const dc = pc.createDataChannel("dualbooth-frames", { ordered: true });
      setupDataChannel(dc);
    }

    pc.onnegotiationneeded = async () => {
      if (role !== "host" || pc.signalingState !== "stable") return;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socketRef.current?.sendOffer(offer);
      } catch {
        // ignore negotiation race
      }
    };

    return pc;
  }, [localStream, role, setupDataChannel, socketRef]);

  // Attach or replace video track if localStream arrives or resumes after tab switch
  useEffect(() => {
    const pc = pcRef.current;
    if (!pc || !localStream) return;
    const senders = pc.getSenders();
    localStream.getTracks().forEach((track) => {
      const existingVideoSender = senders.find(
        (s) => s.track?.kind === track.kind || (!s.track && track.kind === "video")
      );
      if (existingVideoSender) {
        if (existingVideoSender.track?.id !== track.id) {
          existingVideoSender.replaceTrack(track).catch(() => {});
        }
      } else {
        pc.addTrack(track, localStream);
      }
    });
  }, [localStream]);

  const initiateOffer = useCallback(async () => {
    if (role !== "host") return;
    const pc = await ensurePeerConnection();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socketRef.current?.sendOffer(offer);
  }, [ensurePeerConnection, role, socketRef]);

  const handleOffer = useCallback(
    async (sdp: RTCSessionDescriptionInit) => {
      const pc = await ensurePeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      for (const candidate of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
      pendingIceRef.current = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socketRef.current?.sendAnswer(answer);
    },
    [ensurePeerConnection, socketRef]
  );

  const handleAnswer = useCallback(async (sdp: RTCSessionDescriptionInit) => {
    const pc = pcRef.current;
    if (!pc) return;
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    for (const candidate of pendingIceRef.current) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    }
    pendingIceRef.current = [];
  }, []);

  const handleIceCandidate = useCallback(
    async (candidate: RTCIceCandidateInit) => {
      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) {
        pendingIceRef.current.push(candidate);
        return;
      }
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    },
    []
  );

  const sendFrame = useCallback(
    async (captureNumber: number, blob: Blob): Promise<boolean> => {
      const dc = dcRef.current;
      if (!dc || dc.readyState !== "open") return false;
      const buffer = await blob.arrayBuffer();
      const packets = encodeFrameChunks(captureNumber, buffer);
      for (const packet of packets) {
        dc.send(packet);
      }
      return true;
    },
    []
  );

  const closePeerConnection = useCallback(() => {
    reassemblerRef.current.clear();
    pendingIceRef.current = [];
    if (dcRef.current) {
      dcRef.current.close();
      dcRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setRemoteStream(null);
    setDataChannelOpen(false);
    setConnectionState("idle");
  }, []);

  useEffect(() => {
    return () => {
      closePeerConnection();
    };
  }, [closePeerConnection]);

  return {
    remoteStream,
    connectionState,
    dataChannelOpen,
    initiateOffer,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    sendFrame,
    closePeerConnection,
  };
}
