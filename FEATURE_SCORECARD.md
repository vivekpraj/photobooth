# DualBooth — Feature Scorecard

Use this scorecard to verify which features are working automatically and which require manual browser/camera QA.

## Run Automated Feature Scoring
```powershell
.\.venv\Scripts\python.exe scripts/score_features.py
```

## Feature Matrix

| # | Feature Area | Verification Method | Status |
|---|---|---|---|
| 1 | **Room Lifecycle & 2-Person Cap** (`POST /rooms`, `GET`, `join`, `409`, TTL) | Automated (`pytest test_rooms_api.py`) | Verified |
| 2 | **WebSocket Signaling & Zero-Storage Guard** (`clock_sync`, `design_updated`, `capture_scheduled`, `retake`) | Automated (`pytest test_websocket_signaling.py`) | Verified |
| 3 | **64-Combo Design System (`4×4×4`) + Viral Modes** (`Secret Dare`, `Pose Guides`, `Editions`) | Automated (`vitest` `coreLibs.test.ts`) | Verified |
| 4 | **Clock-Offset Math, 16 KB Chunking & Crop-to-Fill** | Automated (`vitest` `coreLibs.test.ts`) | Verified |
| 5 | **Frontend TypeScript & Next.js Production Build** | Automated (`next build`) | Verified |
| 6 | **Live Backend HTTP + WS End-to-End Smoke Check** | Automated (`scripts/score_features.py`) | Verified |
| 7 | **Project Structure & Deployment Configs** (`vercel.json`, `Dockerfile`, `render.yaml`) | Automated (`scripts/score_features.py`) | Verified |
| 8 | **Live Webcam, Solo Test Mode & 2-Tab WebRTC P2P** | Manual Browser QA (`localhost:3000`) | Manual QA |
| 9 | **Mobile Safari / Android Chrome & IG/TikTok WebView Handoff** | Manual Device QA | Manual QA |
