# SplitBill — Shared Expense and Debt Simplification for Friends and Roommates

Term project for **TKU 115 Network-based Application Design**, group **yteam**.

SplitBill lets a group of friends or roommates record shared expenses, split them
equally or with custom shares, see who owes whom, and settle up with the minimum
number of transfers (debt simplification). Amounts are whole NT$ (TWD) integers.

One server, three clients. Every client reads and writes the same data through
the same REST API, so a change made in the browser instantly shows up in the
Electron desktop app and the Android app:

| Client | Tech | Role |
|---|---|---|
| Server | Node.js + Express + SQLite | REST API + serves the browser client |
| Browser | HTML/CSS/vanilla JS (`fetch`) | full web client served by the same server |
| Desktop | Electron | same web UI + native features via IPC |
| Android | Java (Android Studio), zero third-party dependencies | mobile client |

## Demo video

[![SplitBill demo video](docs/video-thumbnail.png)](https://drive.google.com/file/d/1KrO5FXw-Qwh6ZmnQ3rkqBZ19NVKJsaqt/view?usp=sharing)

> *Click the thumbnail to watch the demo video (YouTube / Drive / Panopto).*

## Features

- Register / log in (JWT), edit display name, delete account, per-user total balance across groups
- Groups: create, rename, invite members by student ID / email
- Expenses: title, amount (integer TWD), payer, date, category
  (food / transport / accommodation / entertainment / shopping / other), optional note
- Split **equal** or **custom** (server validates custom splits sum to the expense total)
- Balance dashboard: paid / share / net per member + group total
- Debt simplification: suggested minimum-transfer settlements
- Record settlements (cash / bank transfer / LINE Pay / other + date), history & filters
  (category / member / date range), group summary per category and per month
- Electron extras: activity log file, open log folder, CSV report export (save dialog),
  unfinished-expense draft, offline cache, native notifications, system info panel
- Android: full flow against the same server from the emulator via `10.0.2.2`

## Repository layout

```
README.md                      this file
docs/
  SPECIFICATIONS.md            full specification (the graded term project spec)
  slides.pdf                   presentation slides
server_src/splitbill/          Node.js server + browser client
electron_src/splitbill-electron/  Electron desktop client
android_src/SplitBillAndroid/  Android Studio project
.gitignore
```

## Contributors

Group **yteam**:

| Student ID | Name |
|---|---|
| 413855726 | 劉霞通 |
| 413855619 | 卓府廣 |
| 413855569 | 吳成光 |
| 413855643 | 林神明 |
| 413856229 | 王揚鈿 |

## Prerequisites

- **Node.js v22+** (tested on v22; the grading environment has Node v24 — also fine)
- npm (ships with Node)
- **Electron**: any desktop OS; `npm install` downloads the Electron binary
- **Android**: Android Studio (grading environment has it) with an emulator on API 24+
- No other tools are required. The Android app deliberately uses only
  `HttpURLConnection` and `org.json`, which ship with Android, so the project
  builds with zero third-party dependencies and works offline.

## How to build & run

### 1. Server + browser client

```bash
cd server_src/splitbill
npm install            # express, bcryptjs, jsonwebtoken
npm run seed           # optional: create demo users + "dinner together" group
npm start              # serves API + web client on http://127.0.0.1:3100
```

Open **http://127.0.0.1:3100** in a browser. Demo accounts created by the seed
script use email `<studentId>@splitbill.tw` (e.g. `413855643@splitbill.tw`).

> The server binds to `127.0.0.1` by default. Set `HOST=0.0.0.0` if you want a
> real phone on the same Wi-Fi to reach it; for grading on one PC the default
> is what you want.

### 2. Electron desktop client

```bash
cd electron_src/splitbill-electron
npm install            # downloads Electron
npm start
```

The Electron window loads the same web UI from the server URL
(`http://127.0.0.1:3100` by default; override with the `SPLITBILL_SERVER_URL`
environment variable). Local desktop features (activity log, draft expense,
cache, CSV export, notifications, system info) run through the preload
`contextBridge` (`window.splitbill`); the renderer has no direct Node
access. Activity logs are written to the Electron `userData/logs/` folder
(open it from the in-app button).

### 3. Android client

1. Open `android_src/SplitBillAndroid` in **Android Studio**.
2. Let Gradle sync (first sync downloads Gradle 8.13 + SDK 35 automatically).
3. Run the `app` configuration on an emulator.
4. The app connects to **`http://10.0.2.2:3100`**: `10.0.2.2` is the emulator's
   alias for the host PC's `127.0.0.1`, so make sure the server from step 1 is
   running on the same PC.
5. Cleartext HTTP is required for `10.0.2.2` and is enabled **only** for
   `10.0.2.2` / `127.0.0.1` / `localhost`
   (`res/xml/network_security_config.xml` + `usesCleartextTraffic="true"`).

### Testing all three clients together on one PC (grading setup)

1. Start the server (`npm start` in `server_src/splitbill`).
2. Open `http://127.0.0.1:3100` in a browser — log in as user A.
3. Start the Electron app — log in as user A (or B).
4. Start the Android emulator app — log in as user A (or B).
5. Add an expense in the browser → it appears in Electron and Android;
   add one in Android → it appears in the other two. All three stay in sync
   through the server.

## Security note

`server.js` falls back to a development `JWT_SECRET` if the `JWT_SECRET`
environment variable is not set. For development/grading this is fine; in
production set a real secret via the environment (or a `.env` file — see
`.gitignore`, secrets are not committed).

## License

MIT — course term project.
