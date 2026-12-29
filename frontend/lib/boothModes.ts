import type { ParticipantRole } from "./api";

export type PoseGuideId =
  | "none"
  | "half_heart"
  | "high_five"
  | "cheers"
  | "back_to_back";

export type BoothEditionId =
  | "standard"
  | "digicam_06"
  | "magazine"
  | "receipt";

export interface PoseGuideMeta {
  id: PoseGuideId;
  label: string;
}

export interface BoothEditionMeta {
  id: BoothEditionId;
  label: string;
  subtitle: string;
}

export const POSE_GUIDES: PoseGuideMeta[] = [
  { id: "none", label: "No Guide" },
  { id: "half_heart", label: "Half-Heart" },
  { id: "high_five", label: "High-Five" },
  { id: "cheers", label: "Cheers / Clink" },
  { id: "back_to_back", label: "Back-to-Back" },
];

export const BOOTH_EDITIONS: BoothEditionMeta[] = [
  { id: "standard", label: "Standard", subtitle: "Clean strip" },
  { id: "digicam_06", label: "Digicam '06", subtitle: "REC HUD & ISO 800" },
  { id: "magazine", label: "Magazine", subtitle: "Cover & barcode" },
  { id: "receipt", label: "Receipt", subtitle: "Thermal print" },
];

const SECRET_DARE_DECK: Array<{ host: string; guest: string }> = [
  {
    host: "Make a half-heart at the center seam!",
    guest: "Act totally shocked at what they're doing!",
  },
  {
    host: "90s album cover: look away dramatically.",
    guest: "Stare deadpan straight into the lens.",
  },
  {
    host: "Upside-down peace sign by your cheek!",
    guest: "Copy their exact expression right now!",
  },
  {
    host: "Pretend you're passing them a secret note.",
    guest: "Lean in like you're catching a secret.",
  },
  {
    host: "GRWM pose: fix your hair or glasses mid-flash.",
    guest: "Point at them like they're a celebrity!",
  },
  {
    host: "Big chaotic laugh!",
    guest: "Serious movie-poster pose, zero smiling.",
  },
];

function hashRoomId(roomId: string): number {
  let h = 0;
  for (let i = 0; i < roomId.length; i++) {
    h = (h * 31 + roomId.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getSecretDarePrompt(
  roomId: string,
  shotNumber: number,
  role: ParticipantRole
): string {
  const base = hashRoomId(roomId || "DUAL");
  const idx = (base + Math.max(0, shotNumber - 1)) % SECRET_DARE_DECK.length;
  const pair = SECRET_DARE_DECK[idx];
  return role === "host" ? pair.host : pair.guest;
}

const WAVELENGTH_WORDS: string[] = [
  "Red carpet",
  "Caught lying",
  "Album cover",
  "2am text",
  "Main character",
  "Plot twist",
  "Sunday morning",
  "Secret agent",
  "Victory lap",
];

export function getWavelengthWord(roomId: string, shotNumber: number): string {
  const base = hashRoomId(roomId || "DUAL");
  const idx = (base + Math.max(0, shotNumber - 1)) % WAVELENGTH_WORDS.length;
  return WAVELENGTH_WORDS[idx];
}
