# DualBooth Phase 1 (MVP) — Implementation Plan

## Goal Description
Build **DualBooth Phase 1 (MVP)** in `d:\Photobooth` as specified in [PRD.md](file:///d:/Photobooth/PRD.md): a zero-storage, peer-to-peer (P2P) browser photobooth where two remote participants see each other live side-by-side (**Host = Left**, **Guest = Right**), trigger a clock-synchronized 3-shot countdown, exchange raw JPEG frames directly over a WebRTC `RTCDataChannel`, and compose/export 2×-resolution PNG/JPEG photostrips locally on HTML5 `<canvas>` with a decoupled **4 × 4 × 4 (64-combo)** customization system.

---

## User Review Required

> [!IMPORTANT]
> **Environment & Locked-In Decisions**
> 1. **Root Python Environment (`d:\Photobooth\.venv`):** Created at the project root with **only** the required runtime packages (`fastapi`, `uvicorn[standard]`, `websockets`, `pydantic`) plus `pytest` and `httpx` for automated tests.
> 2. **Lean Frontend (`npm`):** `pnpm` is not installed (`node v24.11.1`, `npm 11.6.2`, `Python 3.12.1`). Frontend uses `npm` with **only** Next.js, React, TypeScript, Tailwind CSS, `framer-motion@^12` (React 19 compatible), `lucide-react`, and `vitest` (dev/test).
> 3. **WebRTC Networking:** Free public STUN (`stun:stun.l.google.com:19302`) enabled by default, with optional TURN server URL/credentials configurable via `.env` variables.
> 4. **Capture & Retake:** Fixed **3-second** countdown per shot (`01/03`, `02/03`, `03/03`) and **full 3-shot strip retake** (clearing previous blobs/canvas state on retake).
> 5. **Phase 1 Scope:** Phase 2 features remain excluded.

## Open Questions

> [!NOTE]
> **Ready for Final Approval**
> All architecture, dependency, and UX decisions above are locked in. Once you approve this plan, we will start with Step 1 (creating `d:\Photobooth\.venv`, `.gitignore`, and installing only the agreed packages) before writing application code.

---

## Proposed Changes

We will execute Phase 1 across **6 sequential milestones** matching [PRD.md](file:///d:/Photobooth/PRD.md#L306-L312):

```mermaid
flowchart LR
    M1["M1: Env & Backend Rooms/WS"] --> M2["M2: Frontend & WebRTC P2P"]
    M2 --> M3["M3: Clock-Synced 3-Shot Capture"]
    M3 --> M4["M4: Canvas Photostrip Engine"]
    M4 --> M5["M5: 4x4x4 Design System & FX"]
    M5 --> M6["M6: QA, Cleanup & Hardening"]
```

---

### Root & Dependency Setup
Scaffold the project structure, environment templates, and dependency locks first so both apps build cleanly.

#### [NEW] .gitignore
Ignore `frontend/node_modules`, `frontend/.next`, `.venv`, `__pycache__`, and `.env*.local`.

#### [NEW] README.md
Local setup instructions for running the FastAPI backend (`:8000`) and Next.js frontend (`:3000`).

---

### Backend (`backend/` — Python 3.12 + FastAPI + WebSockets)
*Covers Milestone 1 (Room Creation & Lifecycle) and signaling/timing for Milestones 2–3.*

#### [NEW] requirements.txt
Pin compatible Python 3.12 dependencies:
```text
fastapi>=0.115.0
uvicorn[standard]>=0.32.0
websockets>=13.0
pydantic>=2.9.0
pytest>=8.3.0
httpx>=0.27.0
```

#### [NEW] app/models/room.py
Pydantic models and enums for `RoomStatus` (`created`, `waiting`, `connecting`, `ready`, `capturing`, `completed`, `expired`), `ParticipantRole` (`host`, `guest`), `DesignConfig`, and `RoomState` (ephemeral in-memory metadata only—zero photo payloads).

#### [NEW] app/services/room_manager.py
In-memory room store with:
- Cryptographically random 6+ char `room_id` generation.
- Strict 2-participant cap (`409 Conflict` / `room_full` on 3rd join).
- 30–60s reconnection grace timer and automatic inactivity TTL cleanup.

#### [NEW] app/routes/rooms.py
REST endpoints:
- `POST /rooms` — Create room and return `{ room_id, invite_url, expires_at }`.
- `GET /rooms/{room_id}` — Return room existence, occupancy, and status (`404`/`410` if missing/expired).
- `POST /rooms/{room_id}/join` — Claim `guest` slot or return `409 Conflict` if full.

#### [NEW] app/websocket/signaling.py
WebSocket endpoint `WS /ws/{room_id}` handling:
- `clock_sync_ping` / `clock_sync_pong` (server timestamp echo for `serverOffsetMs`).
- `participant_joined`, `participant_ready`, `participant_disconnected`.
- Relayed WebRTC signaling (`offer`, `answer`, `ice_candidate`).
- `design_updated` state sync across both peers.
- `capture_request` → `capture_scheduled` (broadcasting `{ capture_number, capture_at }` ~3500ms in the future) → `capture_complete` (advancing `1 → 2 → 3`).

#### [NEW] app/main.py
FastAPI app setup, CORS configuration for the Next.js origin, router registration, and background TTL sweep task.

---

### Frontend (`frontend/` — Next.js App Router + TypeScript + Tailwind + Framer Motion)
*Covers Milestones 2–5 (Camera/WebRTC, Synced Capture, Canvas Composition, and 64-Combo Design System).*

#### [NEW] package.json
Scaffolded with `npx create-next-app@latest frontend --typescript --tailwind --eslint --app --no-src-dir` plus `framer-motion@^12`, `lucide-react`, and devDependencies `vitest`, `@vitejs/plugin-react`, `jsdom`.

#### [NEW] lib/websocket.ts
Typed WebSocket client with automatic reconnect handling and typed event dispatchers matching the backend contract.

#### [NEW] lib/captureSync.ts
Clock-offset estimation (`clock_sync_ping`/`pong` RTT median calculation → `serverOffsetMs`) and precision `capture_at` timer scheduling.

#### [NEW] lib/designConfig.ts
Typed `DesignConfig` and token registry implementing the **4 × 4 × 4 (64-combo)** decoupled matrix:
- **Website Themes (4):** `darkroom`, `retro`, `y2k`, `minimal`
- **Photostrip Formats (4):** `classic` (3×2 vertical), `polaroid` (3 landscape cards), `film_negative` (3×2 + sprocket perforations), `contact_sheet` (3×2 grid)
- **Visual Stylings (4):** `subtle_elegant`, `rich_expressive`, `playful_animated`, `analog_nostalgic`

#### [NEW] lib/imageComposer.ts
Client-side HTML5 `<canvas>` composition engine (2×/300-DPI-equivalent):
- Center crop-to-fill (no face stretching).
- Consistent Visual Styling color grading/grain applied uniformly across both halves.
- Renders all 4 Photostrip Formats and exports lossless **PNG** or compact **JPEG**.

#### [NEW] hooks/useCamera.ts
Requests front camera (`facingMode: "user"`, `audio: false`), detects IG/TikTok/Snapchat in-app WebViews, and handles clean stream track teardown.

#### [NEW] hooks/useWebRTC.ts
Manages `RTCPeerConnection` (STUN + env-configured TURN), `MediaStream` attach, and reliable `RTCDataChannel` chunked binary JPEG transfer (16 KB chunks with `{ captureNumber, chunkIndex, totalChunks }` header + `image_received` ack).

#### [NEW] hooks/useRoom.ts & hooks/useCapture.ts
Coordinates room lifecycle, `design_updated` sync, 3-2-1 countdown UI state, offscreen `<canvas>` frame capture (`image/jpeg`, `0.9`), disconnect-safe abort, and `URL.revokeObjectURL` memory cleanup on retake/exit.

#### [NEW] app/page.tsx, app/create/page.tsx, app/join/[roomId]/page.tsx, app/booth/[roomId]/page.tsx
- Landing & room creation flow with privacy notice (*"Photos are sent directly to your partner in this room and are never stored on our servers"*).
- `/join/[roomId]`: WebView detection prompt (*"Open in Safari / Chrome"*) + camera permission onboarding.
- `/booth/[roomId]`: Live side-by-side `DualCameraGrid` (Host Left / Guest Right, `scaleX(-1)` parity, side-by-side on portrait mobile), `Countdown`, `ThemeSelector`, `PhotoStrip` preview, post-capture re-styling, and PNG/JPEG download.

---

## Verification Plan

### Automated Tests
1. **Backend Unit & WebSocket Tests (`backend/`):**
   ```powershell
   .\.venv\Scripts\python.exe -m pytest backend/tests -v
   ```
   - Verify `POST /rooms`, `GET /rooms/{id}`, `POST /rooms/{id}/join`, 3rd-user `409 Conflict` / `room_full` rejection, TTL expiry, `clock_sync_pong`, `design_updated` relay, and `capture_request` → `capture_scheduled` state transitions.
2. **Frontend Unit Tests & Production Build (`frontend/`):**
   ```powershell
   npm --prefix frontend run test
   npm --prefix frontend run build
   ```
   - Unit-test `captureSync.ts` (clock offset math), `designConfig.ts` (all 64 theme/format/style combinations resolve valid tokens), and DataChannel chunking/reassembly logic.
   - Verify TypeScript compilation and Next.js production build succeed with zero errors.

### Manual Verification
1. **Two-Tab Local Session:** Open `http://localhost:3000` in two browser windows (one normal, one incognito/profile), create a room, join via invite link, and verify:
   - Host appears Left and Guest appears Right on **both** screens.
   - A 3rd tab attempting to join receives `room_full`.
   - Triggering capture runs a synced 3-2-1 countdown for Shots `01/03`, `02/03`, `03/03` and exchanges all 3 frame pairs over `DataChannel`.
   - Switching any of the 4 Website Themes, 4 Photostrip Formats, and 4 Visual Stylings syncs across both tabs and exports a crisp PNG/JPEG.
   - Closing one tab mid-capture safely aborts/pauses without producing mismatched strips.
2. **Mobile & WebView Check:** Open the join URL on a mobile browser (and simulated IG/TikTok user-agent) to verify the *"Open in Safari / Chrome"* handoff prompt and portrait side-by-side layout.
