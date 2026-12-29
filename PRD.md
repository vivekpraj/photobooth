# DualBooth — Product Requirements Document (PRD)

**Version:** 1.0  
**Date:** 2026-12-03  
**Status:** Ready for Engineering (Milestone 1 & 2 Kickoff)  
**Primary Principle:** *The backend coordinates rooms and timing; browsers capture, exchange, and compose all photos with zero permanent server-side photo storage.*

---

## 1. Product Overview & Problem Statement

### 1.1 Vision
**DualBooth** is a browser-based, peer-to-peer (P2P) photobooth webapp designed for friends and couples in long-distance relationships. It recreates the tactile, playful ritual of stepping into a physical photobooth together—seeing each other live side-by-side, counting down together, posing across the center seam, and walking away with a styled, downloadable photostrip—without requiring app installs, user accounts, or server-side photo hoarding.

### 1.2 Why Existing Solutions Fall Short
Based on our competitive audit ([REPORT.md](file:///C:/Users/DELL/.gemini/antigravity/scratch/long-distance-photobooth-analysis/REPORT.md)):
- **Free browser booths** (`LensBooth`, `Shot after Shot`, `PairBooth`, `Next To You`) already offer watermark-free strips for $0, but suffer from a sterile "Zoom call screenshot" aesthetic, mismatched room lighting, lack of cohesive design customization, and zero viral/motion storytelling.
- **Paid couples hubs** (`Angie`, `TogetherLens`) gate clean HD exports behind paywalls or rely on uncanny generative AI portrait merging.
- **Social/video tools** (`FaceTime`, `Discord`, `Snapchat`) bury unstyled screenshots in chat logs rather than producing a deliberate keepsake artifact.

DualBooth's **Phase 1 (MVP)** establishes a rock-solid, zero-storage WebRTC + HTML Canvas foundation with a **64-combination (`4 × 4 × 4`) decoupled design system**, while **Phase 2** layers on the high-virality differentiators (*Async Blind-Reveal + Reveal Cam*, *Director Mode + BTS Loop*, *Post-Snap Bojeong*, and *Parallel Squads + Split-Mail Prints*).

---

## 2. Goals, Non-Goals & Success Metrics

### 2.1 Phase 1 (MVP) Goals
1. **Zero-Friction Entry:** Host creates a room and shares a link; Guest joins in <10 seconds with no signup or app download.
2. **True Co-Presence:** Both participants see each other live side-by-side in consistent Left (Host) / Right (Guest) positions so cross-seam poses (half-hearts, high-fives) align accurately.
3. **Synchronized 3-Shot Capture:** Clock-offset-aware shared countdown triggers simultaneous local frame captures across both devices.
4. **Decoupled 64-Combo Customization:** Independent selection of **4 Website Themes × 4 Photostrip Formats × 4 Visual Styles**, previewable live and editable before downloading.
5. **Zero Permanent Server Photo Storage:** All photo frames travel P2P over WebRTC `DataChannel` and compose locally via HTML Canvas into downloadable PNG/JPEG files.

### 2.2 Explicit Phase 1 Non-Goals
- No user accounts, login walls, or persistent cloud photo galleries.
- No server-side image processing or permanent database storage of user photos.
- No live 30fps client-side AI background segmentation (avoids mobile Safari thermal throttling).
- No `ffmpeg.wasm` client-side video transcoding (avoids 25–30 MB payloads and Safari tab crashes).
- No microphone/audio requirement (users may talk via external calls or pose silently).

### 2.3 Target MVP Metrics
- **Room Join → Camera Ready Rate:** ≥ 75% in native browsers (tracking WebView bounce separately).
- **3-Shot Session Completion Rate:** ≥ 85% once both cameras connect.
- **Strip Download Rate:** ≥ 80% of completed 3-shot sessions.
- **Server Photo Storage Cost:** $0.00 (zero persistent media stored).

---

## 3. User Flows & Room Lifecycle

### 3.1 End-to-End User Journey

```mermaid
sequenceDiagram
    actor A as Person A (Host)
    participant FE_A as Frontend A (Next.js)
    participant BE as FastAPI + WebSocket
    participant FE_B as Frontend B (Next.js)
    actor B as Person B (Guest)

    A->>FE_A: Click "Create Booth"
    FE_A->>BE: POST /rooms
    BE-->>FE_A: { room_id, invite_url }
    A->>B: Share invite link (DM / WhatsApp / Discord)
    B->>FE_B: Open invite link
    Note over FE_B: Detect IG/TikTok WebView -> Prompt "Open in Safari/Chrome" if needed
    B->>FE_B: Allow Front Camera & Join
    FE_B->>BE: POST /rooms/{id}/join + WS connect
    FE_A->>BE: WS connect
    BE-->>FE_A: participant_joined
    FE_A<-->FE_B: WebRTC Offer / Answer / ICE via WS
    Note over FE_A,FE_B: Direct P2P MediaStream + DataChannel Active (Host=Left, Guest=Right)
    A->>BE: capture_request (or B triggers)
    BE-->>FE_A: capture_scheduled (capture_number: 1, capture_at)
    BE-->>FE_B: capture_scheduled (capture_number: 1, capture_at)
    Note over FE_A,FE_B: Synced 3-2-1 Countdown -> Local Canvas Frame Capture
    FE_A->>FE_B: Frame 1 Blob (Chunked DataChannel)
    FE_B->>FE_A: Frame 1 Blob (Chunked DataChannel)
    Note over FE_A,FE_B: Repeat for Captures 2 & 3 -> Compose & Style Locally -> Download PNG/JPEG
```

### 3.2 Screen Layout & Left/Right Orientation Rules
- **Fixed Side Assignment:** On **both** participants' screens, **Host (Person A) is always Left** and **Guest (Person B) is always Right**.
  - Host sees: `[ You (Left) | Friend (Right) ]`
  - Guest sees: `[ Friend (Left) | You (Right) ]`
- **Mirroring Parity:** Each user's front camera is mirrored horizontally (`scaleX(-1)`) for natural selfie framing, and the same horizontal orientation is preserved in the WebRTC stream/Canvas capture so what both users see live on screen matches the final rendered photostrip pixel-for-pixel.
- **Mobile Viewport:** On portrait phones, the two camera feeds remain **side-by-side** (two vertical cells next to each other) rather than stacked vertically, preserving cross-seam posing.

### 3.3 Room Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> Created: Host creates room
    Created --> Waiting: Host connects via WS
    Waiting --> Connecting: Guest joins room (cap=2)
    Connecting --> Ready: WebRTC MediaStream + DataChannel open
    Ready --> Capturing: Either user triggers capture_request
    Capturing --> Ready: Capture 1 or 2 complete (next shot)
    Capturing --> Completed: Capture 3 complete & exchanged
    Completed --> Ready: Users choose Retake
    Connecting --> Waiting: Guest drops (short reconnect grace)
    Capturing --> Ready: Disconnect pauses/aborts active shot safely
    Created --> Expired: Inactivity timeout
    Waiting --> Expired: Inactivity timeout / Host leaves
    Ready --> Expired: Both users leave / TTL reached
    Completed --> Expired: Both users leave / TTL reached
    Expired --> [*]
```

---

## 4. Functional Requirements

### FR-1: Room Management & Access Control (P0)
- **FR-1.1:** `POST /rooms` generates a random, unguessable `room_id` (e.g., 6+ alphanumeric characters or cryptographically random token) with `created_at` and `expires_at`.
- **FR-1.2:** Strict **2-participant maximum** (`host` and `guest`). Any 3rd user attempting to join or connect to WebSocket receives an explicit `room_full` rejection.
- **FR-1.3:** Reconnection grace period (e.g., 30–60 seconds) allows a briefly dropped participant to rejoin their slot before expiring/freeing the session.
- **FR-1.4:** Rooms automatically expire when both participants disconnect or the inactivity TTL is reached.

### FR-2: Media & WebRTC Peer Connection (P0)
- **FR-2.1:** Request front-facing camera (`facingMode: "user"`) via `navigator.mediaDevices.getUserMedia({ video: true, audio: false })`. Microphone is **not** required.
- **FR-2.2:** Detect social in-app WebViews (Instagram, TikTok, Snapchat) where `getUserMedia()` is blocked/restricted and display a clear, one-step **"Open in Safari / Chrome"** handoff screen preserving the exact room URL.
- **FR-2.3:** Establish dual WebRTC channels:
  - `MediaStream` for live side-by-side preview.
  - Reliable `RTCDataChannel` for binary image exchange.
- **FR-2.4:** Configure STUN servers plus short-lived, authenticated TURN credentials (e.g., managed TURN or `coturn`) so connections succeed across strict NATs and mobile cellular networks.
- **FR-2.5:** Display clear connection state indicators (`Waiting for partner`, `Connecting`, `Live`, `Reconnecting`).

### FR-3: Synchronized Capture Engine (P0)
- **FR-3.1:** **Clock Offset Synchronization:** On WebSocket join (and periodically), client and server run a lightweight ping/pong time-sync handshake to estimate `serverOffsetMs` so both browsers trigger capture at the same real-world instant regardless of local device clock drift.
- **FR-3.2:** **Capture Trigger:** Either Host or Guest can click **Capture** (`capture_request`) when room status is `Ready`. Only one capture sequence may run at a time.
- **FR-3.3:** **Scheduled Countdown:** Backend verifies both peers are connected and broadcasts `capture_scheduled` with `capture_number` (`1`, `2`, or `3`) and a future `capture_at` server timestamp (e.g., `now + 3500ms`).
- **FR-3.4:** **Local Frame Capture:** At `capture_at`, each browser draws its `<video>` element onto an offscreen `<canvas>` (`canvas.toBlob(..., "image/jpeg", 0.9)`), capturing the raw camera frame rather than a DOM screenshot.
- **FR-3.5:** **Chunked DataChannel Transfer:** Each browser splits the captured JPEG `ArrayBuffer` into safe DataChannel chunks (e.g., 16 KB chunks with message header `{ captureNumber, chunkIndex, totalChunks }`) and sends it to the peer, emitting `image_received` / `capture_complete` confirmations.
- **FR-3.6:** **Disconnect Safety:** If either participant disconnects or frame transfer times out during `Capturing`, the active capture pauses or safely aborts rather than producing mismatched frames.
- **FR-3.7:** **3-Shot Sequence:** Repeat for Capture 1, 2, and 3, displaying clear progress (`01 / 03`, `02 / 03`, `03 / 03`).

---

### FR-4: 4 × 4 × 4 Customization Matrix & Decoupled Design System (P0/P1)

DualBooth uses **three strictly independent configuration layers** yielding **$4 \times 4 \times 4 = 64$ combinations**. Changing one layer must never overwrite or hardcode another.

| Layer | Scope of Control | Option 1 | Option 2 | Option 3 | Option 4 |
|---|---|---|---|---|---|
| **1. Website Theme** | App UI shell (background, nav, buttons, cards, atmosphere) | **Darkroom** *(Premium Cinematic)* | **Retro** *(Vintage Photobooth)* | **Y2K** *(Playful & Colorful)* | **Minimal** *(Editorial)* |
| **2. Photostrip Format** | Output canvas geometry, cell count/aspect, borders, markings | **Classic Split Strip** *(3×2 vertical)* | **Polaroid Stack** *(3 landscape cards)* | **Film Negative** *(3×2 + perforations)* | **Contact Sheet** *(3×2 grid)* |
| **3. Visual Styling** | Finishing treatment (typography, textures, borders, animations, effects) | **Subtle & Elegant** | **Rich & Expressive** | **Playful & Animated** | **Analog & Nostalgic** |

#### Layer 1: Website Themes (4 Options — Controls Interface Shell)
1. **01. Darkroom — Premium Cinematic:** Deep black/charcoal/dark grey surfaces, electric purple/violet/subtle blue accents, modern bold sans-serif headings, glowing gradient capture button, translucent dark cards, ambient lighting & camera flash.
2. **02. Retro — Vintage Photobooth:** Warm cream/beige/faded brown surfaces, muted red/olive green/vintage orange accents, retro serif & typewriter fonts, rounded vintage camera controls, paper-like cards, film grain/light leaks/subtle fading.
3. **03. Y2K — Playful & Colorful:** Colorful gradients & contrasting surfaces, hot pink/electric blue/lavender/chrome accents, bold playful futuristic fonts, glossy rounded gradient buttons, floating stickers/icons/layered cards, chrome reflections & glowing details.
4. **04. Minimal — Editorial:** White/off-white/charcoal/muted grey surfaces, black/soft beige/restrained accents, elegant serif paired with clean sans-serif, simple understated buttons, whitespace & thin borders, subtle restrained transitions.

#### Layer 2: Photostrip Formats (4 Options — Controls Output Layout & Dimensions)
*Universal rule across all 4 formats: Every individual capture row/card displays **both participants side-by-side** (Person A Left, Person B Right).*
1. **01. Classic Split Strip (`3 rows × 2 columns`):** Tall narrow vertical strip; 3 stacked captures each split evenly (Left: Person A, Right: Person B); consistent white/cream borders; small branding/date footer (`DUALBOOTH · 03 MOMENTS · TWO PEOPLE · ONE MEMORY`).
2. **02. Polaroid Stack (`3 individual landscape cards`):** Three separate thick-bordered white/cream Polaroid cards, each containing both participants side-by-side, extra bottom margin for optional handwritten date/caption, presented slightly overlapping/stacked in preview (and exportable as a composed stack or individual/grid sheet).
3. **03. Film Negative (`3 rows × 2 columns` with analogue framing):** Black/dark film borders, sprocket perforations along vertical edges, frame numbering (`01A`, `02A`, `03A`), optional film roll markings & vintage timestamps, subtle textured analogue finish.
4. **04. Contact Sheet (`3 × 2` clean photographic grid):** Six individual photo cells in 3 rows × 2 columns (each row = 1 synchronized capture; Left column = Person A, Right column = Person B), minimal spacing between cells, optional numbers/labels/timestamps.

#### Layer 3: Visual Styling (4 Options — Controls Finishing Details on UI & Strip)
1. **01. Subtle & Elegant:** Restrained colors, thin borders/outlines, clean typography, soft shadows, minimal decoration, gentle transitions, no excessive gradients/animations.
2. **02. Rich & Expressive:** Bold color combinations, rich gradients, strong typography, layered graphics, distinctive frames, decorative textures, pronounced shadows/highlights, prominent controls.
3. **03. Playful & Animated:** Vibrant accents, rounded playful shapes, stickers/doodles/decorative graphics, animated countdowns, bouncy transitions, camera flash animations, playful capture indicators.
4. **04. Analog & Nostalgic:** Film grain & paper textures, warm color grading, vintage timestamps, light leaks & vignette effects, film-inspired borders, retro typography, slightly faded colors.

#### Customization Functional Requirements
- **FR-4.1:** Users can independently pick any Website Theme, Photostrip Format, and Visual Styling (all 64 combinations supported).
- **FR-4.2:** **Live Pre-Capture Preview:** The active booth UI reflects the chosen Website Theme + Visual Styling, and the camera grid/overlay previews the chosen Photostrip Format proportions.
- **FR-4.3:** **Post-Capture Re-Styling:** After all 3 captures complete, users can preview the final composed strip and switch Formats, Visual Styling, or custom caption/date **before** downloading—without re-shooting.
- **FR-4.4:** **Room-Synced Design State:** Design selections (Theme / Format / Styling / Caption) broadcast over WebSocket (`design_updated`) so both Host and Guest see and download the exact same composed output. *(Implementation note: Milestone 4 ships the core Canvas engine with Classic Split Strip first; Milestone 5 unlocks all 4×4×4 layers cleanly via a typed `DesignConfig` object.)*

---

### FR-5: Browser Photostrip Composition Engine (P0)
- **FR-5.1:** Implemented client-side in `imageComposer.ts` using HTML5 `<canvas>` (2x/300-DPI-equivalent resolution for crisp mobile & print output).
- **FR-5.2:** **Crop-to-Fill:** Automatically center-crops incoming camera frames to match the target cell aspect ratio—never stretching or distorting faces.
- **FR-5.3:** **Consistent Color Grading:** Applies the selected Visual Styling filter (e.g., Analog warm grade + grain) uniformly across both halves so different room lighting blends cohesively.
- **FR-5.4:** **Export:** One-click download as **PNG** (lossless) or **JPEG** (compact shareable).

---

### FR-6: Privacy, Consent & Ephemeral Data (P0)
- **FR-6.1:** Explicit UI notice before joining: *"Photos are sent directly to your partner in this room and are never stored on our servers."*
- **FR-6.2:** Backend never logs, inspects, or persists image payloads.
- **FR-6.3:** Frontend revokes object URLs, clears image `Blob`s, and resets Canvas memory when leaving the room or starting a retake.

---

### FR-7: Phase 2 Roadmap — "Booming" Differentiators (Post-MVP)
Once Milestones 1–6 prove reliable cross-network P2P capture, Phase 2 introduces the four verified differentiators from [REPORT.md](file:///C:/Users/DELL/.gemini/antigravity/scratch/long-distance-photobooth-analysis/REPORT.md):
1. **Dual-Trigger Co-Presence + Mutual-Consent "Reveal Cam":** Add an **Async Blind-Reveal Drop** mode for cross-timezone pairs (with a WebView Envelope Tease → native browser handoff) and an explicit *"3-2-1 Reveal Cam Live!"* reaction recording when both halves unlock.
2. **"Director Mode" Choreography + Crash-Free BTS Reaction Reel:** Timed pose micro-games (*Act casual → Copy their gesture → Make them break character*) + 9:16 BTS motion export via native `MediaRecorder`/WebCodecs (or Animated WebP/GIF + 72h interactive HTML5 replay fallback—zero `ffmpeg.wasm`).
3. **Post-Snap 4-Frame *Bojeong* Studio + "Film Divider" Fallback:** Run single-image client segmentation on only the 4 final stills during the 1.2s "Developing..." screen for unified studio backdrops & Lab lighting parity, gracefully falling back to styled Film Divider framing if lighting/hair confidence is low.
4. **Parallel Open-Slot Squad Booths ($N=2\text{–}4$) + Scoped-TTL / Print-Funded Economics:** 24h parallel group-chat slots auto-rendering for 2–4 friends, strict 72h purge on any temporary async handoff media, \$2.99 *"1-Pays, Whole-Room-Unlocks"* creator packs, and \$16.99–\$19.99 dual-address **Split-Mail** physical keepsake prints funding permanent back-of-card QR BTS hosting.

---

## 5. Technical Architecture & API Contracts

### 5.1 Tech Stack
| Layer | Technology | Purpose |
|---|---|---|
| **Frontend** | Next.js (App Router) + TypeScript | Routing, booth UI, state management |
| **Styling & Motion** | Tailwind CSS + Framer Motion | 4 Website Themes, 4 Visual Styles, countdown/flash/develop animations |
| **Media & P2P** | `MediaDevices` + WebRTC (`MediaStream` & `RTCDataChannel`) | Live dual camera feeds + chunked JPEG frame exchange |
| **Composition** | HTML5 Canvas API | `imageComposer.ts` rendering 4 Formats + Visual Styling + PNG/JPEG export |
| **Backend** | Python FastAPI + WebSockets | Room lifecycle, 2-person cap, WebRTC signaling, `capture_scheduled` sync |
| **State & Infra** | In-memory dict (MVP) → Redis (multi-instance); STUN + managed TURN/`coturn` | Ephemeral room metadata & NAT traversal |

### 5.2 Room Metadata Schema (Ephemeral — No Photos)
```python
room = {
    "room_id": "ABX729",           # Random, unguessable ID
    "status": "waiting",           # created | waiting | connecting | ready | capturing | completed | expired
    "participants": {
        "host": None,              # session_id / connection state (Left side)
        "guest": None              # session_id / connection state (Right side)
    },
    "design": {
        "website_theme": "darkroom",        # darkroom | retro | y2k | minimal
        "photostrip_format": "classic",     # classic | polaroid | film_negative | contact_sheet
        "visual_styling": "subtle_elegant"  # subtle_elegant | rich_expressive | playful_animated | analog_nostalgic
    },
    "capture_count": 0,            # 0..3
    "capture_status": "idle",      # idle | scheduled | transferring
    "created_at": 1796270000000,
    "expires_at": 1796273600000
}
```

### 5.3 REST Endpoints & WebSocket Events
**REST:**
- `POST /rooms` — Create room, return `room_id` & invite URL.
- `GET /rooms/{id}` — Check room existence, occupancy, and status.
- `POST /rooms/{id}/join` — Claim `guest` slot (returns `409 Conflict` if full, `404`/`410` if expired).

**WebSocket (`WS /ws/{room_id}`):**
| Event | Direction | Purpose |
|---|---|---|
| `clock_sync_ping` / `clock_sync_pong` | Client ↔ Server | Estimate device clock offset (`serverOffsetMs`) |
| `participant_joined` | Server → Client | Notify peer joined & assign `host` (Left) / `guest` (Right) |
| `participant_ready` | Client → Server | Camera permission granted & local stream ready |
| `offer` / `answer` / `ice_candidate` | Client ↔ Client (via Server) | WebRTC signaling handshake |
| `design_updated` | Client ↔ Client (via Server) | Sync Website Theme / Photostrip Format / Visual Styling / Caption |
| `capture_request` | Client → Server | Either user requests next synchronized shot |
| `capture_scheduled` | Server → Both | Broadcast `{ capture_number, capture_at }` |
| `image_received` | Client ↔ Client | Confirm DataChannel chunk assembly complete |
| `capture_complete` | Client → Server | Advance `capture_count` (1→2→3) |
| `participant_disconnected` | Server → Client | Pause/abort active capture & start reconnect grace timer |

### 5.4 Proposed Repository Structure
```text
dualbooth/
├── frontend/
│   ├── app/
│   │   ├── page.tsx                 # Landing & Create Booth CTA
│   │   ├── create/page.tsx
│   │   ├── join/[roomId]/page.tsx   # WebView check + camera permission onboarding
│   │   └── booth/[roomId]/page.tsx  # Live DualBooth room + post-shoot studio
│   ├── components/
│   │   ├── CameraPreview.tsx
│   │   ├── DualCameraGrid.tsx       # Fixed Host=Left / Guest=Right layout
│   │   ├── CaptureButton.tsx
│   │   ├── Countdown.tsx
│   │   ├── PhotoStrip.tsx
│   │   └── ThemeSelector.tsx        # 3-layer selector (4 Themes × 4 Formats × 4 Styles)
│   ├── hooks/
│   │   ├── useCamera.ts
│   │   ├── useWebRTC.ts
│   │   ├── useRoom.ts
│   │   └── useCapture.ts
│   └── lib/
│       ├── websocket.ts
│       ├── captureSync.ts           # Clock offset & scheduled capture timer
│       ├── designConfig.ts          # 64-combo typed tokens (Themes, Formats, Styles)
│       └── imageComposer.ts         # HTML Canvas 4-format composition & export
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── routes/rooms.py
│   │   ├── websocket/signaling.py
│   │   ├── services/room_manager.py
│   │   ├── services/session_manager.py
│   │   └── models/room.py
│   └── requirements.txt
└── README.md
```

---

## 6. Non-Functional Requirements & Edge Cases

1. **HTTPS & `wss://` Mandatory:** Browser `getUserMedia()` and WebRTC require secure contexts in production (Vercel frontend + Render/Railway FastAPI backend).
2. **TURN Security:** Use temporary, time-bounded TURN credentials generated server-side—never hardcode static TURN secrets in client bundles.
3. **In-App Browser (WebView) Mitigation:** Instagram/TikTok iOS WebViews block/cripple `getUserMedia()`. Detecting WebView user-agents on `/join/[roomId]` and guiding users to *"Open in Safari / Chrome"* prevents silent black-screen failures.
4. **iOS Single-Device FaceTime Contention:** Active FaceTime *video* calls on iOS lock the camera hardware from Safari. Document in UI tips that live mode works seamlessly alongside Discord, phone/WhatsApp audio calls, or laptop + phone setups.
5. **Memory Safety:** Release `URL.createObjectURL` references and clear Canvas buffers on retake/exit so mobile Safari stays well below tab memory limits.

---

## 7. Implementation Roadmap & Acceptance Checklist

### Phased Milestones
- **Milestone 1 — Room Creation & Lifecycle:** `POST /rooms`, `GET /rooms/{id}`, `POST /rooms/{id}/join`, WebSocket room join/leave, 2-person cap, expiry.
- **Milestone 2 — Camera Connectivity & WebRTC:** Camera permission flow, WebView detection, `DualCameraGrid` (Host Left / Guest Right), WebRTC `MediaStream` + `DataChannel` + STUN/TURN across different networks.
- **Milestone 3 — Synchronized Capture:** Clock offset sync, `capture_request` → `capture_scheduled`, `3-2-1` countdown, offscreen Canvas JPEG capture, chunked `DataChannel` exchange, disconnect abort/retry.
- **Milestone 4 — Photostrip Engine:** 3-capture workflow, crop-to-fill Canvas composition (`Classic Split Strip` first), PNG/JPEG download.
- **Milestone 5 — 64-Combo Customization & Visual Experience:** Independent `Website Theme` (4) × `Photostrip Format` (4) × `Visual Styling` (4) system, room-synced `design_updated`, flash & darkroom "developing" animations, retake/download screens.
- **Milestone 6 — Deployment & Reliability:** HTTPS/`wss://`, ephemeral TURN credentials, mobile Safari/Android Chrome QA, cleanup verification.

### MVP Release Readiness Checklist (12+ Core Tests)
- [ ] Person A can create a room and copy its unguessable invite link.
- [ ] Person B can join from a different network (and sees a WebView handoff prompt if opened inside IG/TikTok).
- [ ] Both cameras connect and display in consistent positions (Host Left, Guest Right) on both screens.
- [ ] A third participant attempting to join is rejected.
- [ ] Either participant can trigger capture.
- [ ] Both cameras capture at the synchronized `capture_at` timestamp (compensated for clock offset).
- [ ] All 3 pairs of images are exchanged reliably via `DataChannel` and received by both browsers.
- [ ] All 4 Website Themes, 4 Photostrip Formats, and 4 Visual Styles operate independently (64 combinations) without breaking layout or output.
- [ ] Both users can preview, re-style, and download the identical composed PNG/JPEG photostrip.
- [ ] Disconnecting one user pauses or safely aborts an active capture.
- [ ] Room expires automatically and client-side temporary blobs/canvas data are cleared.
- [ ] Zero photographs are logged or permanently stored on the server.
