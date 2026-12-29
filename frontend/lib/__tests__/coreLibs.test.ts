import { describe, expect, it } from "vitest";
import {
  ALL_PHOTOSTRIP_FORMATS,
  ALL_VISUAL_STYLINGS,
  ALL_WEBSITE_THEMES,
  resolveDesignTokens,
} from "../designConfig";
import {
  aggregateClockOffsets,
  computeClockOffsetSample,
  getLocalCaptureTimeMs,
} from "../captureSync";
import { ChunkReassembler, encodeFrameChunks } from "../chunkTransfer";
import { computeCenterCropRect } from "../imageComposer";
import {
  BOOTH_EDITIONS,
  getSecretDarePrompt,
  getWavelengthWord,
  POSE_GUIDES,
} from "../boothModes";

describe("designConfig 4x4x4 matrix", () => {
  it("resolves all 64 independent combinations with valid tokens", () => {
    const keys = new Set<string>();
    for (const theme of ALL_WEBSITE_THEMES) {
      for (const format of ALL_PHOTOSTRIP_FORMATS) {
        for (const styling of ALL_VISUAL_STYLINGS) {
          const resolved = resolveDesignTokens({
            website_theme: theme.id,
            photostrip_format: format.id,
            visual_styling: styling.id,
            caption: "DualBooth Test",
          });
          keys.add(resolved.combinationKey);
          expect(resolved.theme.shellClass.length).toBeGreaterThan(0);
          expect(resolved.format.canvasWidth).toBeGreaterThan(0);
          expect(resolved.format.canvasHeight).toBeGreaterThan(0);
          expect(resolved.styling.canvasFilter.length).toBeGreaterThan(0);
        }
      }
    }
    expect(keys.size).toBe(64);
  });
});

describe("captureSync clock offset math", () => {
  it("computes offset and rejects high-RTT outliers", () => {
    const samples = [
      computeClockOffsetSample(1000, 1525, 1050), // rtt 50, midpoint 1025, offset +500
      computeClockOffsetSample(2000, 2510, 2020), // rtt 20, midpoint 2010, offset +500
      computeClockOffsetSample(3000, 3900, 3800), // rtt 800 (outlier), offset +500
      computeClockOffsetSample(4000, 4515, 4030), // rtt 30, midpoint 4015, offset +500
    ];
    const offset = aggregateClockOffsets(samples);
    expect(offset).toBe(500);
    expect(getLocalCaptureTimeMs(10500, offset)).toBe(10000);
  });
});

describe("chunkTransfer 16KB DataChannel chunking", () => {
  it("splits and reassembles binary payloads even out of order", async () => {
    const payload = new Uint8Array(40000);
    for (let i = 0; i < payload.length; i++) {
      payload[i] = i % 251;
    }

    const packets = encodeFrameChunks(2, payload.buffer, 16384);
    expect(packets.length).toBe(3);

    const reassembler = new ChunkReassembler();
    expect(reassembler.push(packets[2])).toBeNull();
    expect(reassembler.push(packets[0])).toBeNull();
    const result = reassembler.push(packets[1]);

    expect(result).not.toBeNull();
    expect(result!.captureNumber).toBe(2);
    const out = new Uint8Array(await result!.blob.arrayBuffer());
    expect(Array.from(out)).toEqual(Array.from(payload));
  });
});

describe("imageComposer crop-to-fill geometry", () => {
  it("center-crops wide sources for narrower targets without stretching", () => {
    const rect = computeCenterCropRect(1920, 1080, 400, 300);
    expect(rect.sy).toBe(0);
    expect(rect.sHeight).toBe(1080);
    expect(rect.sWidth).toBeCloseTo(1440, 2);
    expect(rect.sx).toBeCloseTo(240, 2);
  });
});

describe("boothModes prompts, guides, and editions", () => {
  it("returns asymmetric Secret Dare prompts for host and guest", () => {
    const hostPrompt = getSecretDarePrompt("ROOM99", 1, "host");
    const guestPrompt = getSecretDarePrompt("ROOM99", 1, "guest");
    expect(hostPrompt.length).toBeGreaterThan(0);
    expect(guestPrompt.length).toBeGreaterThan(0);
    expect(hostPrompt).not.toBe(guestPrompt);
    expect(getWavelengthWord("ROOM99", 1).length).toBeGreaterThan(0);
    expect(POSE_GUIDES.length).toBe(5);
    expect(BOOTH_EDITIONS.length).toBe(4);
  });
});
