export const DEFAULT_CHUNK_SIZE_BYTES = 16384; // 16 KB

export interface ChunkHeader {
  kind: "frame_chunk";
  captureNumber: number;
  chunkIndex: number;
  totalChunks: number;
}

export interface ChunkAck {
  kind: "image_received";
  captureNumber: number;
}

export function encodeFrameChunks(
  captureNumber: number,
  buffer: ArrayBuffer,
  chunkSizeBytes = DEFAULT_CHUNK_SIZE_BYTES
): ArrayBuffer[] {
  const source = new Uint8Array(buffer);
  const totalChunks = Math.max(1, Math.ceil(source.byteLength / chunkSizeBytes));
  const packets: ArrayBuffer[] = [];

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const start = chunkIndex * chunkSizeBytes;
    const end = Math.min(source.byteLength, start + chunkSizeBytes);
    const slice = source.subarray(start, end);

    const headerBytes = new TextEncoder().encode(
      JSON.stringify({
        kind: "frame_chunk",
        captureNumber,
        chunkIndex,
        totalChunks,
      } satisfies ChunkHeader)
    );

    // Frame layout: [4-byte uint32 headerLen][header JSON][payload bytes]
    const packet = new Uint8Array(4 + headerBytes.byteLength + slice.byteLength);
    const view = new DataView(packet.buffer);
    view.setUint32(0, headerBytes.byteLength, false);
    packet.set(headerBytes, 4);
    packet.set(slice, 4 + headerBytes.byteLength);
    packets.push(packet.buffer);
  }

  return packets;
}

export function decodeFrameChunkPacket(packet: ArrayBuffer): {
  header: ChunkHeader;
  payload: Uint8Array;
} {
  if (packet.byteLength < 4) {
    throw new Error("Chunk packet too short");
  }
  const view = new DataView(packet);
  const headerLen = view.getUint32(0, false);
  if (4 + headerLen > packet.byteLength) {
    throw new Error("Invalid chunk header length");
  }
  const headerBytes = new Uint8Array(packet, 4, headerLen);
  const header = JSON.parse(new TextDecoder().decode(headerBytes)) as ChunkHeader;
  const payload = new Uint8Array(packet, 4 + headerLen);
  return { header, payload };
}

export class ChunkReassembler {
  private readonly buckets = new Map<
    number,
    { totalChunks: number; parts: Map<number, Uint8Array> }
  >();

  push(packet: ArrayBuffer): { captureNumber: number; blob: Blob } | null {
    const { header, payload } = decodeFrameChunkPacket(packet);
    if (header.kind !== "frame_chunk") return null;

    let bucket = this.buckets.get(header.captureNumber);
    if (!bucket || bucket.totalChunks !== header.totalChunks) {
      bucket = {
        totalChunks: header.totalChunks,
        parts: new Map<number, Uint8Array>(),
      };
      this.buckets.set(header.captureNumber, bucket);
    }

    bucket.parts.set(header.chunkIndex, payload);
    if (bucket.parts.size < bucket.totalChunks) {
      return null;
    }

    let totalBytes = 0;
    for (let i = 0; i < bucket.totalChunks; i++) {
      const part = bucket.parts.get(i);
      if (!part) return null;
      totalBytes += part.byteLength;
    }

    const assembled = new Uint8Array(totalBytes);
    let offset = 0;
    for (let i = 0; i < bucket.totalChunks; i++) {
      const part = bucket.parts.get(i)!;
      assembled.set(part, offset);
      offset += part.byteLength;
    }

    this.buckets.delete(header.captureNumber);
    return {
      captureNumber: header.captureNumber,
      blob: new Blob([assembled], { type: "image/jpeg" }),
    };
  }

  clear(): void {
    this.buckets.clear();
  }
}
