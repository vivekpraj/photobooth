# DualBooth (Phase 1 MVP)

Zero-storage, peer-to-peer browser photobooth webapp. The FastAPI backend coordinates ephemeral rooms, 2-participant access control, WebRTC signaling, and synchronized capture scheduling while browsers capture, exchange, and compose all photos locally with zero server-side photo storage.

## Repository Structure

- `backend/` — FastAPI REST & WebSocket signaling service (`:8000`)
- `frontend/` — Next.js App Router client (`:3000`, planned in Milestone 2+)
- `.env.example` — Environment template for backend and frontend configuration

## Local Setup (Milestone 1 — Backend)

1. Copy `.env.example` to `.env` (or export environment variables as needed).

2. Create the Python 3.12 virtual environment and install backend dependencies:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
   ```

3. Run the FastAPI backend (`:8000`):
   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --host 0.0.0.0 --port 8000
   ```

4. Run the backend test suite:
   ```powershell
   .\.venv\Scripts\python.exe -m pytest backend/tests -v
   ```

5. Frontend placeholder (`:3000`, available once Milestone 2 scaffolds `frontend/`):
   ```powershell
   npm --prefix frontend install
   npm --prefix frontend run dev
   ```
