# MediaFlow Production Deployment Guide

## 1. Single Node Process Architecture
Run **exactly ONE** Node process for MediaFlow.
- The FIFO job queue (`jobQueue.js`), active `AbortController` map (`jobManager.js`), inspect cache, and SSE client registry (`sseManager.js`) all live in memory inside the single Node process.
- Do **not** run multiple instances behind a load balancer or use `pm2` cluster mode (`instances > 1`), as requests and SSE streams would hit different processes that do not share queue/SSE state.

## 2. Storage Volume & Quotas
- Mount `STORAGE_DIR` (e.g. `/mnt/mediaflow-storage/downloads`) on its own dedicated EBS volume so runaway media files cannot fill the root OS partition.
- Set `MAX_STORAGE_GB` safely below the EBS volume size (for example, `MAX_STORAGE_GB=40` on a 50 GB volume) and configure `MIN_FREE_DISK_GB=2` as a hard admission floor.
- The SQLite database (`DB_PATH`) holds only disposable job/playlist metadata records (older terminal records are purged automatically after `JOB_RECORD_TTL_DAYS`).

## 3. Keeping `yt-dlp` Up to Date
- Extractors break frequently as upstream sites change. Schedule a daily systemd timer or cron job to update `yt-dlp`:
  ```bash
  pip install -U yt-dlp
  ```

## 4. Cookies File Permissions
- If `YT_DLP_COOKIES_PATH` is configured, store the Netscape-format cookies file outside the repository (e.g. `/etc/mediaflow-cookies.txt`) with strict permissions owned by the service user:
  ```bash
  chown mediaflow:mediaflow /etc/mediaflow-cookies.txt
  chmod 0600 /etc/mediaflow-cookies.txt
  ```

## 5. Reverse Proxy & Systemd Setup
1. Build the frontend (`cd frontend && npm run build`) so `frontend/dist` exists.
2. Copy `deploy/nginx.mediaflow.conf.example` into `/etc/nginx/sites-available/mediaflow` and enable TLS. Ensure `TRUST_PROXY=1` and `COOKIE_SECURE=true` are set in `/etc/mediaflow.env`.
3. Copy `deploy/mediaflow.service.example` to `/etc/systemd/system/mediaflow.service`, create `/etc/mediaflow.env` from `.env.example`, then enable and start:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now mediaflow
   ```
