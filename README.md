# AttendanceIQ — Enterprise HRMS & Hardware Attendance System

Full-stack attendance, muster roll, leave/regularization, and biometric/RFID/QR hardware portal powered by:
- **Backend:** Node.js + Express (`server.js`) with Role-Based Access Control (JWT + RBAC)
- **Database:** Embedded persistent **SQLite** (`db.js` → `./data/attendance.db`)
- **Frontend:** Angular 18 dashboard (`frontend/`)

---

## Run in Google Cloud Shell Editor

1. **Get the code into Cloud Shell Editor**
   - Either push to GitHub from AI Studio and `git clone <your-repo-url>` in Cloud Shell Terminal, or upload/unzip the exported project folder into your Cloud Shell workspace (`~/qr-attendance-system`).
   - Open the folder in **Cloud Shell Editor** (`Open Workspace`).

2. **Configure environment variables (optional but recommended)**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` to set a persistent `JWT_SECRET` (for example generated with `openssl rand -hex 32`) and optionally adjust `PORT` or `DB_PATH` (`./data/attendance.db`).

3. **Install dependencies & build Angular frontend (one command)**
   ```bash
   npm run setup
   ```

4. **Start the full-stack app + SQLite backend**
   ```bash
   npm start
   ```
   - Server starts on `http://0.0.0.0:3000` and automatically creates/initializes the SQLite database at `./data/attendance.db`.
   - Click **Web Preview** (top-right in Cloud Shell Editor) → **Change port** → `3000` → **Preview** (or run `PORT=8080 npm start` to use Cloud Shell's default port `8080`).

5. **Optional: Run Angular dev server separately (hot rebuild)**
   - Terminal 1: `npm start` (Express + SQLite on `:3000`)
   - Terminal 2: `npm start --prefix frontend` (`ng serve` on `:5000`, proxying `/api` to `:3000`)

---

## Demo Accounts (Seeded Automatically on First Boot)
- **HR Admin (`ADMIN`):** `admin` / `pass123`
- **Manager / Teacher (`TEACHER`):** `teacher1` / `pass123`
- **Employee / Student (`STUDENT`):** `student1` / `pass123`

## Key Endpoints
- `GET /api/health` — Backend & SQLite database health check
- `POST /api/auth/login` & `POST /api/auth/register`
- `GET/POST/PUT/DELETE /api/users` (RBAC-scoped)
- `POST /api/attendance/punch`, `POST /api/attendance/scan`, `GET /api/attendance/muster`
- `GET/POST/PATCH /api/leaves` & `/api/regularizations`
- `GET/POST/DELETE /api/shifts` & `/api/policies`
- `GET/POST/DELETE /api/devices`, `POST /api/devices/punch` (`x-device-key`)
