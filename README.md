# Nexus Chat

A full Discord-style chat app with servers, channels, DMs, friends, and auto-deleting messages (7 days).

## Features
- Create & join servers with invite codes
- Text channels inside servers
- Friend requests & direct messages
- Messages auto-delete after 7 days
- Real-time messaging via WebSockets
- JWT authentication

---

## Project Structure

```
chatapp/
├── server/        ← Node.js + Express + WebSockets + SQLite
│   ├── index.js
│   └── package.json
└── client/        ← React frontend
    ├── src/
    │   ├── App.js
    │   └── App.css
    ├── public/
    │   └── index.html
    └── package.json
```

---

## Step 1 — Deploy the backend to Render

1. Push this whole folder to a GitHub repo (make a free account at github.com if needed).
   - Create a new repo, then run:
     ```
     git init
     git add .
     git commit -m "initial"
     git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
     git push -u origin main
     ```

2. Go to **render.com** and sign up / log in.

3. Click **New → Web Service**.

4. Connect your GitHub repo.

5. Set these settings:
   - **Root directory**: `server`
   - **Runtime**: Node
   - **Build command**: `npm install`
   - **Start command**: `npm start`

6. Add environment variables (under "Environment"):
   - `JWT_SECRET` → any long random string, e.g. `mysupersecretkey123abc`
   - `PORT` → `3001` (Render may override this automatically)

7. Click **Create Web Service**. Wait for it to deploy.

8. Copy your Render URL — it'll look like: `https://your-app-name.onrender.com`

---

## Step 2 — Deploy the frontend to Render (or Netlify/Vercel)

### Option A — Render Static Site

1. Click **New → Static Site** in Render.
2. Connect the same GitHub repo.
3. Set:
   - **Root directory**: `client`
   - **Build command**: `npm install && npm run build`
   - **Publish directory**: `build`
4. Add environment variable:
   - `REACT_APP_API_URL` → your backend URL from Step 1 (e.g. `https://your-app-name.onrender.com`)
5. Deploy. You'll get a URL like `https://nexus-chat.onrender.com`.

### Option B — Netlify (easier)

1. Go to netlify.com → **Add new site → Import from Git**.
2. Connect repo, set base directory to `client`.
3. Build command: `npm run build`, publish directory: `build`.
4. In **Site settings → Environment variables**, add:
   - `REACT_APP_API_URL` = your Render backend URL
5. Deploy.

---

## Step 3 — Turn it into an Android APK

1. Install Node.js (nodejs.org) if you haven't.

2. Install the tools:
   ```bash
   npm install -g @capacitor/cli
   ```

3. In the `client` folder, build the React app pointing to your live backend:
   ```bash
   cd client
   REACT_APP_API_URL=https://your-backend.onrender.com npm run build
   ```

4. Set up Capacitor:
   ```bash
   npm install @capacitor/core @capacitor/android
   npx cap init "Nexus Chat" com.nexuschat.app --web-dir build
   npx cap add android
   npx cap sync
   ```

5. Open in Android Studio:
   ```bash
   npx cap open android
   ```

6. In Android Studio:
   - Wait for Gradle to finish syncing
   - Click **Build → Build Bundle(s)/APK(s) → Build APK(s)**
   - Find the APK in `android/app/build/outputs/apk/debug/`

7. Transfer the APK to your phone and install it (enable "Install from unknown sources" in settings).

---

## Running locally (for development)

### Backend
```bash
cd server
npm install
JWT_SECRET=devsecret node index.js
# Runs on http://localhost:3001
```

### Frontend
```bash
cd client
npm install
REACT_APP_API_URL=http://localhost:3001 npm start
# Opens http://localhost:3000
```

---

## Notes

- Messages are automatically deleted every hour if they're older than 7 days.
- The SQLite database file (`chat.db`) is stored in the server folder. On Render's free tier, this resets on redeploy — for persistent storage, upgrade to a paid plan or swap SQLite for a free Postgres database (Render provides one free).
- The server invite code is shown in the channel sidebar and in the "Create channel" modal — share it with friends to let them join.
