# MediaFlow

**MediaFlow** is a full-stack media downloading and format conversion application. It supports audio conversion, video merging, playlist batch processing with ZIP archive streaming, real-time progress updates via Server-Sent Events (SSE), job cancellation, and retry capabilities.

---

## Features

- **Single Audio Extraction & Conversion**: Extract audio from supported media sources into **MP3** (up to 320kbps), **M4A**, or **WebM** using FFmpeg.
- **Single Video Download & Merging**: Stream video and audio tracks and multiplex them into **MP4** containers.
- **Playlist Audio & Video Processing**: Batch process playlists sequentially with per-item progress tracking and partial-failure tolerance (`completed_with_errors`).
- **ZIP Archive Export**: Stream completed playlist items as ZIP archives directly from the browser.
- **Real-Time SSE Progress Updates**: Event-driven status tracking (`job:progress`, `job:completed`, `job:failed`, `job:cancelled`).
- **Job Cancellation & Retry**: Cancel active or queued jobs and retry failed or cancelled jobs.
- **Restart Recovery**: Automatic database scan on server boot to mark interrupted active jobs as failed.

---

## Tech Stack

- **Frontend**: React 19, Vite 6, Tailwind CSS v4, Lucide React, native `fetch` + `EventSource` (SSE).
- **Backend**: Express 5, Node.js 22 LTS, SQLite (`better-sqlite3`), `archiver`, Pino logging, Zod validation.
- **External Binaries**: `yt-dlp`, `ffmpeg`, and `ffprobe`.

---

## Prerequisites & Installation

### 1. External Binaries

Ensure `yt-dlp` and `ffmpeg` / `ffprobe` are installed on your system PATH or configured via environment variables:

- **Windows (Winget)**:
  ```powershell
  winget install yt-dlp
  winget install Gyan.FFmpeg
  ```
- **macOS (Homebrew)**:
  ```bash
  brew install yt-dlp ffmpeg
  ```
- **Linux (Debian/Ubuntu)**:
  ```bash
  sudo apt update && sudo apt install ffmpeg
  pip install --user yt-dlp
  ```

### 2. Dependencies Installation

Install root, backend, and frontend dependencies:

```bash
# Root
npm install

# Backend
cd backend
npm install
cd ..

# Frontend
cd frontend
npm install
cd ..
```

---

## Configuration (`.env`)

Create a `.env` file in the project root or `backend/` based on `.env.example`:

```env
PORT=3000
HOST=127.0.0.1
FRONTEND_ORIGIN=http://localhost:5173
ALLOWED_DOMAINS=archive.org,commons.wikimedia.org,youtube.com,www.youtube.com,music.youtube.com
MAX_PLAYLIST_ITEMS=100
MAX_CONCURRENT_JOBS=2
MAX_FILE_SIZE_MB=1024
MAX_STORAGE_GB=10
YT_DLP_PATH=yt-dlp
FFMPEG_PATH=ffmpeg
FFPROBE_PATH=ffprobe
```

---

## Running the Application

### Option A: Run Both Together

From the project root:

```bash
npm run dev
```

### Option B: Run Services Separately

1. **Backend Server**:
   ```bash
   cd backend
   npm start        # Production mode
   # or
   npm run dev      # Watch mode
   ```
   *Runs at `http://127.0.0.1:3000`*

2. **Frontend Development Server**:
   ```bash
   cd frontend
   npm run dev
   ```
   *Runs at `http://localhost:5173`*

---

## Automated Test Suites

Run the backend test suite:

```bash
cd backend
npm test
```

---

## Production Build

To bundle the frontend for production:

```bash
cd frontend
npm run build
```
Vite outputs the optimized assets to `frontend/dist`.
