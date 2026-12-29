# DualBooth — Complete Project Documentation

> **Primary Principle:** *The backend coordinates rooms, WebRTC signaling, and capture timing; browsers capture, exchange, and compose all photos with zero permanent server-side photo storage.*

---

## 1. Project Overview & Scope
**DualBooth** is a peer-to-peer (P2P) browser photobooth web application for friends and long-distance couples.
- **Phase 1 (Current MVP):** Zero-account, zero-storage WebRTC live side-by-side booth (**Host = Left**, **Guest = Right**), clock-synchronized 3-shot countdown, chunked `RTCDataChannel` JPEG exchange, 64-combination (`4 × 4 × 4`) strip customization, and local 2× HTML5 `<canvas>` PNG/JPEG export.
- **Phase 2 (Excluded for now):** Async Blind-Reveal server storage, Reveal Cam video, AI segmentation, Squads ($N=2\text{–}4$), and Split-Mail physical prints.

---

## 2. Tech Stack & Dependencies

### Backend (`backend/` + root `.venv` on Python 3.12.1)
- **Framework:** `fastapi` + `pydantic` (REST endpoints + validation)
- **WebSocket Server:** `uvicorn[standard]` + `websockets`
- **Testing:** `pytest` + `httpx`

### Frontend (`frontend/` via `npm`)
- **Framework:** Next.js 16.5.1 (App Router), React 19, TypeScript
- **Styling & Motion:** Tailwind CSS v4, `framer-motion@^12`, `lucide-react`
- **Client Media:** `@mediapipe/tasks-vision` (post-snap segmentation), `gifenc` (client-side Animated GIF encoding)
- **Testing:** `vitest@^3`, `@vitejs/plugin-react@^4`, `jsdom`

### External / Browser Services
- **STUN:** `stun:stun.l.google.com:19302` (default)
- **TURN (Optional):** Configurable via `TURN_URLS` + `TURN_SECRET` (HMAC time-bounded credentials) or `TURN_USERNAME`/`TURN_CREDENTIAL` in `.env`
- **P2P Media & Data:** Browser `navigator.mediaDevices.getUserMedia`, `RTCPeerConnection`, `RTCDataChannel`

---

## 3. Repository Structure

```text
d:\Photobooth\
├── .venv/                         # Root Python 3.12 virtual environment
├── .env.example                   # Environment variable template
├── .gitignore                     # Ignores .venv, node_modules, .next, .env*
├── PRD.md                         # Product Requirements Document
├── PROJECT_LOG.md                 # Chronological change log
├── PROJECT_DOCS.md                # This complete technical reference
├── README.md                      # Setup & run guide
├── render.yaml                    # Render deployment config for FastAPI backend
├── backend/
│   ├── Dockerfile                 # Container build for FastAPI
│   ├── requirements.txt           # Minimal Python dependency pins
│   ├── app/
│   │   ├── main.py                # FastAPI app, CORS, background TTL sweep
│   │   ├── models/room.py         # RoomStatus, DesignConfig, REST schemas
│   │   ├── routes/rooms.py        # /health, /ice-servers, /rooms, /rooms/{id}/join
│   │   ├── services/
│   │   │   ├── room_manager.py    # Ephemeral room state, 2-cap, grace, sync logic
│   │   │   └── session_manager.py # WebSocket connection registry & safe send/close
│   │   └── websocket/signaling.py # WS /ws/{room_id}, photo-payload rejection guard
│   └── tests/
│       ├── test_rooms_api.py      # 14 REST & TTL tests
│       └── test_websocket_signaling.py # 21 WebSocket, sync & security tests
└── frontend/
    ├── package.json
    ├── vitest.config.ts
    ├── vercel.json                # Vercel deployment config for Next.js
    ├── app/
    │   ├── layout.tsx             # Root layout (offline-safe system fonts)
    │   ├── page.tsx               # General landing page & Create Booth CTA
    │   ├── create/page.tsx        # Pre-room setup + Live Strip Preview
    │   ├── join/[roomId]/page.tsx # WebView detection, camera check & guest join
    │   └── booth/[roomId]/page.tsx# Live P2P booth, Solo Test Mode & Studio
    ├── components/
    │   ├── CameraPreview.tsx      # Video element with scaleX(-1) & live filter
    │   ├── DualCameraGrid.tsx     # Fixed Host=Left / Guest=Right + format frame
    │   ├── Countdown.tsx          # Animated 3-2-1 overlay + Shot 0X/03 badge
    │   ├── CaptureButton.tsx      # Trigger button for synchronized shots
    │   ├── ThemeSelector.tsx      # 4x4x4 decoupled selector + caption input
    │   └── PhotoStrip.tsx         # Developing animation + PNG/JPEG export
    ├── hooks/
    │   ├── useCamera.ts           # Front camera acquisition & WebView detection
    │   ├── useWebRTC.ts           # PeerConnection, MediaStream & DataChannel
    │   ├── useRoom.ts             # WebSocket lifecycle, clock sync & design sync
    │   └── useCapture.ts          # Synced countdown, offscreen capture & solo mode
    └── lib/
        ├── api.ts                 # Typed REST client
        ├── websocket.ts           # DualBoothSocket typed WS client
        ├── captureSync.ts         # Clock offset math & precision timer
        ├── chunkTransfer.ts       # 16 KB binary packet encoder & reassembler
        ├── designConfig.ts        # Constant app shell + 4x4x4 token registry
        ├── boothModes.ts          # Secret Dare prompts, Pose Guides, Booth Editions
        ├── soundFx.ts             # Web Audio countdown beeps, shutter click, print chime
        ├── backgroundSegmenter.ts # Post-snap @mediapipe/tasks-vision Studio Backdrops
        ├── livePhotoGif.ts        # Client-side Animated GIF strip encoder (gifenc)
        ├── imageComposer.ts       # Dynamic-height 2x HTML5 Canvas strip & single-frame composer
        └── __tests__/coreLibs.test.ts
```

---

## 4. Backend Architecture & API Contracts

### Room State Machine (`RoomStatus`)
`created` → `waiting` → `connecting` → `ready` ↔ `capturing` → `completed` → `expired`
- **2-Participant Cap:** Strictly `host` (Left) and `guest` (Right). Any 3rd join returns `409 Conflict` (`room_full`) on REST or closes WS with `4009`.
- **Reconnection Grace:** 30–60s grace window on disconnect; mid-capture disconnect safely aborts the active shot and returns room to `ready`/`connecting`.
- **Zero Photo Storage Guard:** `signaling.py` rejects binary WS frames (`4008`) and scans JSON keys/values for `data:image/`, `base64`, `image`, `blob`, etc. (`photo_payload_rejected`).

### REST Endpoints
- `GET /health` — Health check (`{ status: "ok" }`).
- `GET /ice-servers` — Returns STUN + optional static or HMAC-signed TURN ICE server list.
- `POST /rooms` — Creates room with random `room_id`, returns `{ room_id, invite_url, role: "host", session_id, design, expires_at }`.
- `GET /rooms/{room_id}` — Returns room occupancy, status, and design config.
- `POST /rooms/{room_id}/join` — Claims `guest` slot (or reclaims existing `session_id`), returns `{ room_id, role, session_id, status, design, capture_count }`.

### WebSocket Events (`WS /ws/{room_id}?role=...&session_id=...`)
- `clock_sync_ping` / `clock_sync_pong`: Server echoes `server_time` so client estimates `serverOffsetMs` via fastest-half RTT median (`captureSync.ts`).
- `participant_joined` / `participant_ready` / `participant_disconnected`: Presence & readiness transitions.
- `offer` / `answer` / `ice_candidate`: Sanitized WebRTC SDP/ICE relay.
- `design_updated`: Broadcasts `DesignConfig` changes to both peers.
- `capture_request` → `capture_scheduled`: Schedules `capture_at = now + 3500ms` for shot `1`, `2`, or `3`.
- `capture_complete`: Advances `capture_count` once both peers acknowledge.
- `retake_request`: Resets `capture_count` to `0` after completion.

---

## 5. Frontend Logic & Functions

### WebRTC & Chunked Transfer (`useWebRTC.ts`, `chunkTransfer.ts`)
- Host creates `RTCDataChannel("dualbooth-frames", { ordered: true })`.
- Captured JPEG `Blob`s (`0.9` quality, horizontally mirrored on offscreen `<canvas>`) are split by `encodeFrameChunks()` into **16 KB packets** (`[4-byte headerLen][JSON header][payload]`).
- `ChunkReassembler` reassembles out-of-order packets into a `Blob` and sends `{ kind: "image_received", captureNumber }` ack.

### 4 × 4 × 4 Design System & Canvas Composer (`designConfig.ts`, `imageComposer.ts`)
- **Constant App Shell (`CONSTANT_APP_SHELL`):** Keeps the website chrome dark and steady; only the strip/booth preview changes.
- **Layer 1 — Strip Palette:** `darkroom`, `retro`, `y2k`, `minimal`.
- **Layer 2 — Photostrip Format:** `classic` (3×2 vertical), `polaroid` (3 tilted cards), `film_negative` (35mm sprockets + `01A`), `contact_sheet` (`#01L/#01R` grid). Canvas height is computed dynamically to eliminate dead space.
- **Layer 3 — Photo Lighting & Effects:** `subtle_elegant` (*Ring Light Studio*), `rich_expressive` (*Noir B&W Spotlight*), `playful_animated` (*Sunset Pop & Washi*), `analog_nostalgic` (*Disposable '98* with light leaks, grain, and LCD date).
- **Crop-to-Fill:** `computeCenterCropRect()` center-crops incoming frames to match cell aspect ratio without stretching faces.

### Viral Booth Modes (`boothModes.ts`)
- **Secret Dare Chaos (`getSecretDarePrompt`):** Deterministic per-room, per-shot asymmetric prompts for `host` and `guest` (e.g., *"Make a half-heart at the center seam!"* vs *"Act totally shocked at what they're doing!"*).
- **Cross-Seam Pose Guides (`POSE_GUIDES`):** Translucent SVG overlays (`half_heart`, `high_five`, `cheers`, `back_to_back`) centered on `DualCameraGrid`.
- **Booth Editions (`BOOTH_EDITIONS`):** Live HUD and Canvas strip overlays for `standard`, `digicam_06` (`● REC 00:03`, `ISO 800`), `magazine` (`ISSUE #01`, barcode), and `receipt` (thermal print + barcode).
- **Blind Mirror & Wavelength:** `Blind mirror` blurs the partner's live feed until Shot 3 prints; `Wavelength` (`getWavelengthWord()`) flashes shared vibe prompts per shot.
- **9:16 Story Card (`composeStoryCard()`):** Exports a `1080×1920` Warm Darkroom vertical card centered with the strip for Instagram Stories / TikTok.

### Sound FX & Post-Snap Studio Backdrops (`soundFx.ts`, `backgroundSegmenter.ts`)
- **Web Audio Sound FX:** Synthesizes 3-2-1 countdown beeps, mechanical shutter click, and print chime with zero external audio assets (muteable via booth header).
- **Post-Snap AI Backdrops:** Lazily loads `@mediapipe/tasks-vision` `ImageSegmenter` on the 3 final captured frames when a Studio Backdrop (`velvet_curtain`, `seoul_subway`, `cyber_grid`, `studio_cream`) is selected, with graceful fallback to original photos if unavailable.
- **Printer-Slot & Individual Frame Save:** `PhotoStrip.tsx` slides the strip out of a physical kiosk dispenser slot and supports downloading Shot 01, 02, or 3 individually (`composeSingleFrame()`).

---

## 6. Environment Variables (`.env.example`)
- **Backend:** `CORS_ORIGINS`, `PUBLIC_FRONTEND_URL`, `NEXT_PUBLIC_STUN_URLS`, `TURN_URLS`, `TURN_SECRET` (or `TURN_USERNAME` / `TURN_CREDENTIAL`), `TURN_TTL_SECONDS`.
- **Frontend:** `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`.

---

## 7. Verification Commands
- **Backend Tests:** `.\.venv\Scripts\python.exe -m pytest backend/tests -v` (35 tests)
- **Frontend Unit Tests:** `npm --prefix frontend run test` (Vitest)
- **Frontend Build:** `npm --prefix frontend run build`
- **Full Feature Scorecard:** `.\.venv\Scripts\python.exe scripts/score_features.py` (see `FEATURE_SCORECARD.md`)
