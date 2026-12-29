# DualBooth — Project Log

Chronological record of all work, decisions, fixes, and milestones completed in `d:\Photobooth`. Updated on every change.

---

## 2026-12-03
- **Project Kickoff & PRD Review:** Reviewed [PRD.md](file:///d:/Photobooth/PRD.md) (Phase 1 MVP + Phase 2 roadmap) and competitive analysis in `REPORT.md`.
- **Implementation Plan Locked:** Agreed on Phase 1 MVP scope (Phase 2 excluded), root Python `.venv` (`d:\Photobooth\.venv`), lean `npm` Next.js frontend, STUN + optional `.env` TURN, and fixed 3s countdown with full 3-shot retake.
- **Backend Core Implemented (`backend/`):**
  - Created `d:\Photobooth\.venv` (Python 3.12.1) with `fastapi`, `uvicorn[standard]`, `websockets`, `pydantic`, `pytest`, `httpx`.
  - Implemented `backend/app/models/room.py`, `backend/app/routes/rooms.py`, `backend/app/services/room_manager.py`, `backend/app/services/session_manager.py`, `backend/app/websocket/signaling.py`, `backend/app/main.py`.
  - Added 35 automated backend unit/WebSocket tests in `backend/tests/test_rooms_api.py` and `backend/tests/test_websocket_signaling.py` (all 35 passing).

## 2026-12-08
- **Frontend Scaffold (`frontend/`):**
  - Scaffolded Next.js 16.5.1 (App Router, TypeScript, Tailwind CSS v4) with `npm`.
  - Installed `framer-motion@^12`, `lucide-react`, and devDependencies `vitest@^3`, `@vitejs/plugin-react@^4`, `jsdom`.
- **Core Libraries & 64-Combo Canvas Engine:**
  - Built `frontend/lib/api.ts`, `frontend/lib/websocket.ts`, `frontend/lib/captureSync.ts`, `frontend/lib/chunkTransfer.ts`, `frontend/lib/designConfig.ts`, and `frontend/lib/imageComposer.ts`.
  - Added unit tests in `frontend/lib/__tests__/coreLibs.test.ts` (4/4 passing).
- **Hooks, Components & Pages:**
  - Built `useCamera.ts`, `useWebRTC.ts`, `useRoom.ts`, `useCapture.ts`.
  - Built `CameraPreview.tsx`, `DualCameraGrid.tsx`, `Countdown.tsx`, `CaptureButton.tsx`, `ThemeSelector.tsx`, `PhotoStrip.tsx`.
  - Built routes `/`, `/create`, `/join/[roomId]`, `/booth/[roomId]`.
- **Production Deployment Configs:**
  - Added `frontend/vercel.json`, `backend/Dockerfile`, and `render.yaml`.
  - Verified live FastAPI HTTP + WebSocket smoke check (`SMOKE_CHECK_PASSED`).
- **Solo Test Mode Added:**
  - Added `triggerSoloTestShot()` in `useCapture.ts` and `"Test Without Guest"` toggle in `/booth/[roomId]` so single-device localhost testing works without a guest.
- **UI & Canvas Strip Fixes:**
  - Fixed dynamic `canvas.height` calculation in `imageComposer.ts` to eliminate empty bottom whitespace on `Classic Split Strip`, `Film Negative`, and `Polaroid Stack`.
  - Added `CONSTANT_APP_SHELL` so the app UI stays constant while only the Strip/Booth preview updates.
  - Added center Ring-Light illumination, edge rim-lighting gradients, tilted overlapping Polaroid cards, washi tape/stickers, and Disposable '98 light leaks + LCD date stamps.
  - Cleaned `/` landing page to be a general intro without mode buttons, and upgraded `/create` Live Strip Preview to reflect all 4 formats + 4 palettes + 4 lighting modes live.
- **Living Documentation Created:**
  - Created `PROJECT_LOG.md` and `PROJECT_DOCS.md` in root.
- **Viral Booth Modes Added (`frontend/lib/boothModes.ts` + Booth & Composer):**
  - **Mode 1 — Secret Dare Chaos Mode:** Asymmetric per-shot pose prompts for Host and Guest (`getSecretDarePrompt`).
  - **Mode 2 — Cross-Seam Pose Guides:** Translucent SVG alignment guides (`half_heart`, `high_five`, `cheers`, `back_to_back`) across the center seam in `DualCameraGrid.tsx`.
  - **Booth Editions & Pose Guides Visual Boost:**
  - Upgraded `Digicam '06` (full corner viewfinder brackets + dark HUD bar), `Magazine` (bold red masthead banner + cover story callout + barcode), `Receipt` (thermal header/footer + itemized lines + full-width barcode) in `imageComposer.ts`, and enlarged Cross-Seam Pose Guide SVGs in `DualCameraGrid.tsx`.
- **Flagship UI Redesign & Automated Feature Scorecard:**
  - Replaced text shutter pill with concentric circular shutter button (`CaptureButton.tsx`).
  - Converted `ThemeSelector.tsx` into a clean 4-tab Studio (`Palette | Format | Lighting | Caption`).
  - Added floating studio pedestal in `PhotoStrip.tsx`, frosted-glass camera dock in `booth/[roomId]/page.tsx`, and 3-shot strip hero mockup on `/`.
  - Added `scripts/score_features.py` and `FEATURE_SCORECARD.md` for one-command feature health scoring.
- **Kiosk UI Overhaul, Sound FX, Printer-Slot Reveal, Individual Frame Save & Post-Snap AI Backdrops:**
  - Replaced generic purple SaaS UI with a matte `#0b0b0c` Photoism/Kiosk aesthetic (`CONSTANT_APP_SHELL` + physical prints fan hero on `/`).
  - Added `frontend/lib/soundFx.ts` (Web Audio API countdown beeps, shutter click, print chime + mute toggle).
  - Added `frontend/lib/backgroundSegmenter.ts` (`@mediapipe/tasks-vision` post-snap person segmentation + 5 Studio Backdrops: `Original Room`, `Velvet Curtain`, `Seoul Metro`, `Cyber Neon`, `Studio Cream`).
  - Added Printer-Slot slide-out reveal and `Shot 01`/`02`/`03` individual frame PNG downloads in `PhotoStrip.tsx` and `imageComposer.ts`.

## 2026-12-10
- **Live-Photo Animated GIF Strip (`gifenc`):**
  - Installed `gifenc` and created `frontend/lib/livePhotoGif.ts` (`composeAnimatedStripGif`).
  - Updated `useCapture.ts` to capture 3-frame micro-bursts during countdowns and wired a **"Live GIF"** export button in `PhotoStrip.tsx` (100% client-side, zero server storage).
- **Feathered Studio Backdrops & *Bojeong* Luminance Matching:**
  - Upgraded `frontend/lib/backgroundSegmenter.ts` with `2.5px` blurred alpha feathering, automatic foreground luminance lift for dim rooms, and realistic seamless studio backdrops (`Photoism Grey`, `Velvet Stage`, `Seoul Pastel`, `Golden Hour`).
- **Direct Social Media Sharing:**
  - Added `IG / TikTok / Share` (Web Share API with file attachment), `Copy Image` (Clipboard API for Discord/WhatsApp Web), plus WhatsApp & X quick share buttons in `PhotoStrip.tsx`.
- **Bug Fix — Design Carryover (`/create` → `/booth/[roomId]`):**
  - Fixed `useRoom.ts` so `design` state updates when `session.design` loads from `sessionStorage` after mount, preserving the user's selected Palette, Format, and Lighting into the booth.

## 2026-12-11
- **Full `/unslop` UI Pass (Warm Darkroom Direction):**
  - Switched `CONSTANT_APP_SHELL` in `designConfig.ts` to the Warm Darkroom ramp (`#161513` page, `#1c1a18` surface, `#262421` raised, `#efe9de` cream ink, `#e5853b` safelight amber accent).
  - Removed purple glows, emojis in UI/hero mockup, wide-tracked uppercase micro-labels, sub-12px text, exclamation marks, and excessive `rounded-full` pill clutter across `/`, `/create`, `/join/[roomId]`, `/booth/[roomId]`, `CaptureButton.tsx`, `Countdown.tsx`, `ThemeSelector.tsx`, `PhotoStrip.tsx`, and `DualCameraGrid.tsx`.
  - Standardized headings to weight `500`, sentence-case labels, `8px–16px` nested radii, `16px` (`strokeWidth={1.5}`) Lucide icons, and `tabular-nums` frame counters (`1/3`, `2/3`, `3/3`).
- **Signature Viral Hooks Added (Zero Server Storage):**
  - **Blind Mirror Mode:** Frosted/blurred partner feed (`blur-2xl`) during all 3 live shots in `CameraPreview.tsx` & `DualCameraGrid.tsx`, revealing both halves together when the printer slot slides out the final strip.
  - **Wavelength Sync Challenge:** Shared 1–2 word vibe prompts (`getWavelengthWord` in `boothModes.ts`) displayed live per shot.
  - **9:16 Story Card Export:** `composeStoryCard` in `imageComposer.ts` + `Story 9:16` export button in `PhotoStrip.tsx` rendering a `1080×1920` Instagram/TikTok-ready card.
- **Bug Fix — Blind Mirror Blur & No-Scroll Booth Layout:**
  - Fixed inline `style.filter` overriding Tailwind `blur-2xl` in `CameraPreview.tsx` (now combines `blur(28px) brightness(0.55)` inline + `backdrop-blur-xl` overlay).
  - Constrained `DualCameraGrid` to `max-w-3xl` and tightened booth spacing so the entire live booth fits on a standard laptop viewport without scrolling.
- **Privacy — Auto Camera Off:**
  - `useCamera.ts`, `useWebRTC.ts`, and `booth/[roomId]/page.tsx` now immediately stop the camera stream when switching tabs (`visibilitychange` / `pagehide`) or when the 3-shot camera screen closes for the strip studio, and seamlessly re-acquire/replace the WebRTC track on return or retake.
- **Bug Fix — WebRTC Offer Race Condition:**
  - Added `onnegotiationneeded` handling in `useWebRTC.ts` and initial `getRoom()` occupancy check on Host/Guest WS connect in `booth/[roomId]/page.tsx`, plus `serverCaptureCount` tracking in `useRoom.ts`/`useCapture.ts` to prevent `Expected capture_number` mismatches.
- **Bug Fix — Consistent Selfie Mirroring & Dual Live GIF Bursts:**
  - Applied uniform `scaleX(-1)` mirroring to both `CameraPreview.tsx` feeds and `captureLocalFrame()` in `useCapture.ts` so Host, Guest, Live GIF, and the final 3-shot strip all share the exact same selfie-mirrored orientation.
  - Updated `useCapture.ts`, `livePhotoGif.ts`, and `PhotoStrip.tsx` so both Host and Guest micro-bursts (`101/102`, `201/202`, `301/302`) transfer over `RTCDataChannel` and animate together in the exported Live GIF.
  - Added `DoodleStroke` rendering in `imageComposer.ts` (baked into PNG, JPEG, and 9:16 Story exports) and an interactive Pen/Undo/Clear overlay in `PhotoStrip.tsx` (`Cream`, `Amber`, `Crimson`, `Ink`).
  - Audited all 64 (`4 × 4 × 4`) style combinations and created `STYLES_64_REPORT.md`.
