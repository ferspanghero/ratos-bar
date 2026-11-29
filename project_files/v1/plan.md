# v1 Implementation Plan: Ratos Bar

This plan describes the first version of Ratos Bar, a private social listening room for a small
group of friends. Read it top to bottom: the user experience comes first, then the architecture,
then one section per build phase, and finally the verification steps and end-to-end test scenarios.

## Goal

Ratos Bar lets up to five friends listen to the same music together in one shared room. Friends
take turns as DJs in a booth, each playing from a personal queue built with Spotify search, while
everyone chats and votes on the current track. Every listener streams from their own Spotify
Premium account, kept in sync by the server, and the whole app runs as a single Cloudflare Worker.

## Constraints

These are external facts the design is built around.

- **Spotify Development Mode** allows five allowlisted Spotify accounts per app, added by email in
  the Spotify Developer Dashboard. The app owner must hold an active Premium subscription; if it
  lapses, the app stops working for everyone.
- **Spotify Web Playback SDK** (the official in-browser player) runs in desktop browsers only, and
  every listener needs Premium. `GET /me` exposes no subscription level, so a non-Premium account
  is detected when the SDK reports an `account_error`.
- **Spotify search** returns at most 10 results per request in Development Mode.
- **Spotify redirect URIs** must be HTTPS, except loopback IP literals (`http://127.0.0.1:<port>`).
  `localhost` is rejected, so local development runs on `127.0.0.1`.
- **Cloudflare Durable Objects** (single-instance stateful objects with storage) are available on
  the Workers Free plan when SQLite-backed. Incoming WebSocket messages bill at a 20:1 ratio,
  outgoing messages are free, and hibernated objects incur no duration charges.

## User Experience

The app has two screens: a sign-in screen and the room.

### Sign in

1. A friend opens the app URL and sees "Ratos Bar" with a **Sign in with Spotify** button.
2. Spotify asks them to approve the requested permissions, then redirects back into the room.
3. On later visits the session cookie signs them in automatically.

### The room

Three columns under a slim top bar. The bar centers the room title (rat logo, "Ratos Bar", and a
connection dot) with the signed-in user and Log out on the right. There is one room, so there is no
room list.

```
+------------------------------------------------------------------------------------+
|                          (rat) Ratos Bar  *                    (A) Ana   [Log out] |
+---------------------------+-----------------------------------+--------------------+
| [Queue 5] [Search]        | [art] Song Title        [Be a DJ] | [NOPE]   ___  [DOPE]|
|---------------------------|       Artist          [Sync] [vol]|   0    /  /  \   2  |
| [art] Digital Love  [^][x]|       DJ: Bia               [+]   |       (needle)     |
| UP NEXT  Daft Punk  3:20  | 1:12 [=========-------]     3:45  |--------------------|
| [art] Around the World    |-----------------------------------| [Rats 3][Cheese    |
| [art] Taj Mahal           | (A)    (B)*    (C)   DJs in booth |  board]            |
| ...                       |-----------------------------------| (A) Ana   DJ   o   |
|                           | Messages                          | (B) Bia   DJ   o   |
|                           |  -> Ana joined the booth          | (C) Caio  you  o   |
|                           |  Bia                              |                    |
|                           |  this one slaps                   |                    |
| [Empty]      [Shuffle]    | [ Squeak your mind          ] SEND|                    |
+---------------------------+-----------------------------------+--------------------+
```

- **Left, the queue panel.** Two tabs. **Queue** lists the user's tracks (art, title, artist, length)
  with a button to move a track to the top and one to remove it; the first track carries an "Up
  next" label when the user is in the booth. **Search** is the type-ahead: results appear as rows,
  a click or Enter adds one, and a check marks tracks already queued. **Empty** (a second click
  confirms) and **Shuffle** sit along the bottom.
- **Middle, the stage.** The now-playing header has the art, title, artist, and DJ, with **Be a DJ**
  or **Step down**, **Skip** for the current DJ, **Start listening** (then **Sync** and a volume
  control), and **+** to add the playing track to the user's own queue. Under it come a progress
  bar, a row of the DJs in the booth (the current DJ ringed, a badge on each rat that gave the
  track a thumbs up), and the chat with its compose bar.
- **Right, votes and rats.** **Nope** and **Dope** buttons flank a half-circle dial whose needle
  leans with the room's votes. Below, tabs for **Rats** (who is online, with a DJ pill and the same
  thumbs-up badge) and the **Cheese board** (all-time DJ points).
- **Phones.** One panel at a time (Queue, Room, Rats), chosen from a bottom bar; the Room panel
  keeps the vote buttons on top.

### Primary workflow

1. Ana signs in and clicks **Start listening** (browsers require a click before audio plays). Her
   browser becomes a Spotify playback device and starts the current track at the room's position.
2. She opens the **Search** tab and types "daft". After a 300 ms pause, up to 10 suggestions appear;
   arrow keys and Enter (or a click) add a track to her queue.
3. She clicks **Be a DJ**. When her turn comes, the top track of her queue plays for everyone.
4. Friends chat and vote. Each thumbs up earns Ana one point. If more than half of the connected
   listeners other than Ana vote thumbs down, the track is skipped.
5. When her track ends, the turn passes to the next DJ. The Cheese board tab shows all-time points.

### Room rules

The room behaves like a radio: nobody pauses it for everyone, and volume and mute are local.

| Rule | Behavior |
|---|---|
| Start | When nothing plays and the booth has an eligible DJ, the next eligible DJ's top track starts. |
| Eligible DJ | Connected, with a non-empty queue. Ineligible DJs are skipped in rotation. |
| Advance | On track end (server alarm) or skip, the turn passes to the next eligible DJ after the current one, whose top track starts and moves to the bottom of that queue. With no eligible DJ the room is silent, and playback resumes automatically once a DJ becomes eligible. |
| Solo DJ | Cycles through their own queue, repeating it from the top after the last track. |
| Booth size | At most five DJs, in join order. |
| Leaving the booth | If the DJ is playing, their track is skipped at once and the next eligible DJ starts (the room goes quiet when nobody is eligible); otherwise nothing is interrupted. The DJ's queue is kept. |
| Offline DJ | Skipped when their turn comes; removed from the booth after two consecutive missed turns. Any successful turn resets the count. |
| DJ skip | The current DJ may skip their own track. |
| Stale actions | Votes and skips name the play they target; one aimed at a play that already ended is rejected, so a late or double click never hits the next track. |
| Votes | One vote per member per track: up, down, or cleared. The current DJ cannot vote on their own track. Votes reset when the track changes. |
| Vote skip | Skip when `downs > eligibleVoters / 2`, where `eligibleVoters` is the number of connected members minus the current DJ and `downs` counts their thumbs down. A tie does not skip. A DJ alone cannot be voted off. The rule is checked on every vote and whenever a member disconnects. |
| Points | When a track ends or is skipped, its DJ earns one point per thumbs up. Thumbs down never subtracts. |
| Queue | Add, remove, move to any position, empty, or shuffle. At most 50 tracks per member; the same track URI cannot appear twice in one member's queue. Emptying or shuffling touches only the caller's queue, never the track already playing, and does nothing to a queue too short to change. Queues survive leaving the booth and disconnecting. |
| Chat | Trimmed text of 1 to 500 characters. The room keeps the last 200 messages, including system lines ("Caio joined the booth", "Skipped by vote", "Now playing ..."). A line may mention rats as `@name` (exact roster name); mentions are found and highlighted by the browser from the text, with no server field. |

### HTTP API

All endpoints live under `/api`. Errors use the envelope
`{ "error": { "code": "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "RATE_LIMITED" | "UPSTREAM" | "INTERNAL", "message": "..." } }`.
Every endpoint except the auth flow requires the session cookie.

| Method and path | Purpose | Response |
|---|---|---|
| `GET /api/auth/login` | Starts Spotify OAuth (Authorization Code with PKCE) | `302` to `accounts.spotify.com/authorize` |
| `GET /api/auth/callback?code&state` | Finishes OAuth, upserts the user, sets the session cookie | `302` to `/` |
| `POST /api/auth/logout` | Clears the session cookie | `204` |
| `GET /api/me` | Current user; `testStage: true` in the TEST stage | `{ id, displayName, avatarUrl?, testStage? }` |
| `GET /api/spotify/token` | Short-lived access token for the Web Playback SDK | `{ accessToken, expiresAt }` |
| `GET /api/search?q=<text>` | Track type-ahead (`q` of at least 2 characters) | `{ tracks: TrackDto[] }` (at most 10) |
| `POST /api/queue` with `{ trackId }` | Adds a Spotify track to the caller's queue; the Worker fetches trusted metadata | `204` |
| `GET /api/leaderboard` | All-time DJ points | `{ rows: [{ userId, displayName, points, plays }] }` |
| `GET /api/room/ws` | WebSocket upgrade into the room | `101` |
| `POST /api/test/login` with `{ name }` | TEST stage only: signs in a fake Spotify identity | `204` |
| `POST /api/test/reset` | TEST stage only: wipes the room and every table between E2E specs | `204` |

`TrackDto` is `{ id, uri, name, artists: string[], album, imageUrl, durationMs }`.

### WebSocket protocol

Messages are JSON objects with a `type` field. Every server message carries `serverNow` (epoch
milliseconds), which clients use to estimate their clock offset.

Client to server:

| `type` | Fields | Effect |
|---|---|---|
| `chat` | `text` | Posts a chat message |
| `vote` | `playId`, `value: "up" \| "down" \| null` | Sets or clears the caller's vote on that play |
| `booth.join` / `booth.leave` | none | Enters or leaves the DJ booth |
| `skip` | `playId` | Skips that play (current DJ only) |
| `queue.remove` | `uri` | Removes a track from the caller's queue |
| `queue.move` | `uri`, `toIndex` | Reorders the caller's queue |
| `queue.clear` | none | Empties the caller's queue |
| `queue.shuffle` | none | Shuffles the caller's queue |

Server to client:

| `type` | Fields | When |
|---|---|---|
| `snapshot` | `room` (members and booth seats with avatars, nowPlaying, vote tallies, who gave a thumbs up, own vote, own queue, other DJs' queue lengths) | On connect and after every state change; tailored per recipient |
| `chat.history` | `messages` | On connect |
| `chat` | `message` | On every new chat or system line |
| `error` | `code`, `message` | When a client message is rejected |
| `leaderboard` | none | After a finished play is recorded; clients refetch the leaderboard |

## Architecture

```
Browser: React SPA + Spotify Web Playback SDK
   |  HTTPS /api/*                         |  WebSocket /api/room/ws
   v                                       v
Cloudflare Worker (Hono) --- session + Origin check ---> RoomDO (single instance "main")
   |  OAuth, token, search, queue add,                 |  hibernatable sockets, alarm,
   |  leaderboard                                      |  reducer, snapshot fan-out
   v                                                   v
 D1: users, spotify_tokens, plays          DO SQLite storage: room state, chat
                                                       |
   RoomDO effects: record finished plays into D1 <-----+

Browser playback: PUT api.spotify.com/v1/me/player/play?device_id=... (direct, user's own token)
```

- **One Worker, one origin.** The built SPA ships as static assets; `run_worker_first = ["/api/*"]`
  routes API calls to the Hono app, and every other path falls back to `index.html`.
- **RoomDO** is the single authority for live state. A Durable Object processes events one at a
  time, so concurrent votes, skips, and alarms cannot race.
- **The room reducer** in `shared/room/` holds all room rules as a pure function
  `reduce(state, event, now) -> { state, effects }`. RoomDO is thin glue: it decodes socket
  messages into events, runs the reducer, persists state, and executes effects (broadcast, schedule
  alarm, record play). Unit tests drive the reducer directly.
- **One owner per piece of data.** D1 owns users, encrypted Spotify tokens, and the play history the
  leaderboard is computed from. RoomDO storage owns the booth, queues, current track, votes, missed
  turns, and recent chat. Nothing lives in both.
- **Playback sync.** The server holds `nowPlaying = { playId, track, djId, startedAt }` (the track
  carries `durationMs`).
  Each client plays the track at position `serverNow + clockOffset - startedAt` and corrects drift
  over 2 seconds. Only the server alarm advances tracks; clients never do.

## Bootstrap

- `package.json` (Node 22 or newer) with the scripts `dev`, `dev:worker`,
  `build`, `test`, `test:coverage`, `test:e2e`, `lint`, `typecheck`, `check`, `deploy`.
- Dependencies: `hono`, `react`, `react-dom`. Dev dependencies are the standard toolchain
  (TypeScript, Vite, Vitest with coverage, ESLint, Prettier, Playwright, wrangler,
  `@cloudflare/workers-types`, better-sqlite3 for the D1 test shim, jsdom). No router library: the
  SPA has two screens selected by sign-in state.
- `wrangler.toml`: Worker name `ratos-bar`, `main = "api/index.ts"`, static assets from `./dist`
  with SPA fallback and `run_worker_first = ["/api/*"]`, D1 binding `DB`, Durable Object binding
  `ROOM` for class `RoomDO` with a `new_sqlite_classes` migration, observability logs enabled.
- `vite.config.ts`: React plugin; dev server on `127.0.0.1:5173` proxying `/api` (including
  WebSocket upgrades) to wrangler dev on `127.0.0.1:8787`.
- Vitest config with a `node` project for `shared/` and `api/`, coverage thresholds of 90% line and
  branch on `shared/` and `api/`, and `src/` excluded (covered by E2E).
- `scripts/dev-worker.sh` (behind `npm run dev:worker`) reads the Spotify client id and secret from
  the Secret Service keyring (`service ratos-bar`), generates the local session and encryption keys
  there on first run, and exports them into `wrangler dev`. `.gitignore` covers `.dev.vars`, `dist`,
  `node_modules`, `.wrangler`, `coverage`, `test-results`.

## Room Reducer (`shared/room/`)

- `types.ts`: `Track`, `Member`, `NowPlaying`, `RoomState` (members with connection counts, booth
  order, turn pointer, queues keyed by user id, votes keyed by user id, missed-turn counts,
  nowPlaying), `ChatMessage`, the `RoomEvent` union, and the `Effect` union.
- `protocol.ts`: client and server message types plus `parseClientMessage(raw)`, which validates
  shape and limits and returns a typed event or a `VALIDATION` error.
- `reducer.ts`: `reduce(state, event, ctx)` handling `connect`, `disconnect`, `chat`, `vote`,
  `boothJoin`, `boothLeave`, `skip`, `queueAdd`, `queueRemove`, `queueMove`, and `alarm`,
  implementing every rule in the Room rules table. `ctx` supplies the clock and an id generator,
  so tests are deterministic. Effects:
  - `broadcast`: send fresh per-recipient snapshots.
  - `chat(message)`: append and fan out a chat or system line.
  - `scheduleAlarm(at)`: at the current track's end.
  - `recordPlay({ djId, track, startedAt, endedAt, ups, downs, endReason })` where `endReason` is
    `ended`, `skipped_vote`, or `skipped_dj`.
- An `alarm` only means "check now": it ends the current play when its end time has passed, and
  otherwise re-arms for that end time. Early, duplicate, or stale alarms are therefore harmless.
- `snapshot.ts`: `toSnapshot(state, viewerId)` producing the per-recipient view (own vote, own
  queue, tallies, other DJs' queue lengths).
- `shared/playback.ts`: pure sync math for the browser player (clock offset, expected position,
  drift decision, reconnect backoff).

## Data Layer

### D1 schema (`migrations/0001_init.sql`)

```sql
CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  spotify_id    TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  avatar_url    TEXT,
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

CREATE TABLE spotify_tokens (
  user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_enc TEXT    NOT NULL,
  access_token_enc  TEXT    NOT NULL,
  access_expires_at INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

CREATE TABLE plays (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  dj_user_id  INTEGER NOT NULL REFERENCES users(id),
  track_uri   TEXT    NOT NULL,
  track_name  TEXT    NOT NULL,
  artists     TEXT    NOT NULL,
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER NOT NULL,
  ups         INTEGER NOT NULL,
  downs       INTEGER NOT NULL,
  end_reason  TEXT    NOT NULL CHECK (end_reason IN ('ended', 'skipped_vote', 'skipped_dj'))
);
CREATE INDEX plays_dj ON plays(dj_user_id);
```

`spotify_id` is Spotify's stable account identifier, so its `UNIQUE` constraint is a genuine
uniqueness rule. Rows are addressed by the surrogate `id`. Timestamps are epoch milliseconds.

### Repositories (`api/repos/`)

- `usersRepo`: `upsertBySpotifyId`, `findById`.
- `tokensRepo`: `save`, `findByUserId`.
- `playsRepo`: `insert`, `leaderboard()` computing `SUM(ups)` and `COUNT(*)` per DJ joined with
  `users`, ordered by points then plays then display name.

### Room storage

RoomDO stores two keys: `room` (the serialized `RoomState`) and `chat` (the last 200
`ChatMessage`s). It loads both on first use after waking and writes the changed keys after every
event. Play records go to D1 after the alarm is armed and snapshots are sent, because D1 calls are
external I/O during which the runtime may deliver other events.

## Auth and Spotify

- `api/crypto.ts`:
  - HMAC-SHA256 sign and verify for session cookies, with constant-time comparison.
  - AES-GCM-256 encrypt and decrypt for tokens, keyed from base64 `TOKEN_ENC_KEY`, with a random
    12-byte IV per value, stored as base64 of `iv || ciphertext`. The owning user id is bound in
    as additional authenticated data, so a token row copied to another user does not decrypt.
  - PKCE verifier and S256 challenge.
- Session cookie `rb_session`: signed `{ userId, issuedAt }`, `HttpOnly; Secure; SameSite=Lax;
  Path=/`, 30-day lifetime.
- OAuth state cookie `rb_oauth`: signed `{ state, codeVerifier }`, 10-minute lifetime. The callback
  rejects a missing or mismatched state.
- Scopes: `streaming user-read-email user-read-private user-read-playback-state
  user-modify-playback-state playlist-modify-private user-read-recently-played`.
- `api/spotify/provider.ts`: a `SpotifyProvider` interface with `exchangeCode`, `refresh`,
  `getMe`, `searchTracks`, `getTrack`. `real.ts` calls `accounts.spotify.com` and
  `api.spotify.com/v1`; `fake.ts` returns fixtures and is selected only when
  `DEPLOYMENT_STAGE=TEST`.
- `api/services/tokens.ts`: `getAccessToken(userId)` returns the cached token when more than 60
  seconds remain; otherwise it refreshes, stores the new access token and any rotated refresh token,
  and returns it. An `invalid_grant` response surfaces as `UNAUTHENTICATED` so the client returns
  to sign-in.
- Search: `q` is trimmed and must be 2 to 100 characters. The Worker calls
  `GET /v1/search?type=track&limit=10&q=...` with the caller's token and maps results to
  `TrackDto`. A Spotify `429` returns `RATE_LIMITED` with the upstream `Retry-After`; other upstream
  failures return `UPSTREAM`.
- Queue add: the Worker calls `getTrack(trackId)` (`GET /v1/tracks/{id}`, available to
  Development Mode apps) with the caller's token, then posts `{ userId, track }` to the room's
  internal `/queue` endpoint.
- Middleware: `requireUser` (verifies the session cookie and loads the user) and `requireOrigin`
  (rejects state-changing requests and WebSocket upgrades whose `Origin` differs from the app
  origin).
- TEST-only: `POST /api/test/login` with `{ name }` creates or loads a fake user and sets the
  session cookie, and `POST /api/test/reset` wipes the room and every table. Both answer 404
  unless `DEPLOYMENT_STAGE=TEST`, which is never set in production.

## Room Durable Object (`api/room/`)

The Durable Object's behavior lives in `room-core.ts` behind a small host interface (storage,
sockets, alarm), so it is unit-tested with a hand-rolled fake. `room-do.ts` adapts the runtime's
Durable Object API onto it and is excluded from coverage, since it needs runtime-only APIs
(`WebSocketPair`, `101` responses). `room-http.ts` handles the internal `/queue` and `/reset`
requests.

- `fetch`: accepts the WebSocket upgrade forwarded by the Worker with the user identity in
  `X-Room-User-Id` and `X-Room-User-Name` headers, plus `X-Room-User-Avatar` when the user has an
  https profile photo. The Worker sets them after verifying the session and drops any copy a
  client sent. It calls `ctx.acceptWebSocket(ws)` (hibernation API) with the identity attached via
  `serializeAttachment`, then applies a `connect` event and sends `chat.history`.
- `webSocketMessage`: parses with `parseClientMessage`, applies the event, and returns a typed
  `error` message to the sender on rejection.
- `webSocketClose` and `webSocketError`: apply `disconnect`.
- `alarm`: applies `alarm`.
- Closing is idempotent per socket, since the runtime may report both a close and an error.
- `queueAdd(userId, track)`: reached through the internal `/queue` endpoint used by
  `POST /api/queue`.
- Effect executor:
  - Broadcasts per-recipient snapshots to `ctx.getWebSockets()`, each tagged with its user.
  - Sets the storage alarm.
  - Records plays into D1 (retry once, then log a warning; failures never block the room).
- After waking from hibernation, the member list is rebuilt from the attachments of the open
  sockets.
- Unit tests drive RoomDO through a hand-rolled fake of the Durable Object context (sockets,
  storage, alarm), adding no new dependency.

## Front End (`src/`)

- `App.tsx`: calls `GET /api/me` and shows `SignIn` or `Room`.
- `lib/api.ts`: a typed fetch wrapper that understands the error envelope.
- `lib/roomSocket.ts`: WebSocket client with exponential backoff reconnect (capped at 10 seconds)
  and clock-offset estimation from `serverNow`.
- `lib/player.ts`: a `PlayerAdapter` interface with a Spotify implementation and a no-op
  implementation used when the app is served with `DEPLOYMENT_STAGE=TEST`.
  - The Spotify implementation loads `https://sdk.scdn.co/spotify-player.js` and creates
    `Spotify.Player` named "Ratos Bar".
  - It fetches tokens from `/api/spotify/token` and keeps them in memory only.
  - On **Start listening** it calls `activateElement()` then `connect()`.
  - On a `nowPlaying` change it calls `PUT /v1/me/player/play?device_id=...` with
    `{ uris: [uri], position_ms }`.
  - Every 10 seconds it checks drift and seeks when the gap exceeds 2 seconds or the track differs.
  - It pauses when the room is silent.
- Components (see the room layout under User Experience):
  - `Room`: the frame, top bar, and phone panel switcher; owns the player and toasts.
  - `QueuePanel` and `SearchTab`: the Queue and Search tabs, Empty (confirms on a second click) and
    Shuffle. Search is debounced (300 ms), aborts stale requests, and supports arrow keys and Enter.
  - `NowPlaying`, `ListenControls`: the stage header, DJ buttons, and the listening controls with
    banners for `account_error` ("Spotify Premium is required to listen"), track `playback_error`
    ("This track is unavailable for you"), and device takeover ("Playback moved to another device.
    Resume here").
  - `DjRow`, `Chat`: the booth avatars and the message list with its compose bar.
  - `VotePanel`: Nope and Dope buttons around the dial.
  - `RatsPanel`, `Leaderboard`: the roster and the cheese board.
  - `Avatar`, `TrackArt`, `DopeBadge`, `RatLogo`, `Icon`: small shared pieces. An avatar falls back
    to the user's initial when there is no photo or it fails to load.
- Pure display logic (time text, dial angle, initials, chat icons) lives in `shared/display.ts`.

## Deployment

- `scripts/deploy.sh`, an idempotent script. It enforces Node 22, runs
  `wrangler login` when needed, creates the `ratos-bar` D1 database if missing, applies
  migrations, sets the four secrets plus `SPOTIFY_REDIRECT_URI`, then builds and deploys.
- Spotify Developer Dashboard setup, documented in the README:
  - Create an app with the Web API and Web Playback SDK enabled.
  - Register the redirect URIs `http://127.0.0.1:5173/api/auth/callback` (local) and
    `https://ratos-bar.<account-subdomain>.workers.dev/api/auth/callback` (production).
  - Add each friend under User Management by name and Spotify account email.

## File Manifest

```
ratos_bar/
├── api/
│   ├── index.ts            # Worker entry: Hono app, RoomDO export
│   ├── app.ts              # route wiring, error envelope, onError
│   ├── crypto.ts           # HMAC, AES-GCM, PKCE
│   ├── middleware.ts       # requireUser, requireOrigin
│   ├── log.ts              # structured JSON logging
│   ├── types.ts            # Env bindings
│   ├── routes/             # auth, me, spotify token, search, queue, leaderboard, room ws, test
│   ├── repos/              # users, tokens, plays
│   ├── services/           # tokens (refresh), queue add
│   ├── spotify/            # provider interface, real, fake
│   └── room/               # room-core (logic), room-do (runtime adapter), room-http, stub
├── shared/                 # room/ (types, protocol, reducer, snapshot) and playback.ts
├── src/                    # React SPA (App, components, lib)
├── migrations/0001_init.sql
├── tst/                    # unit tests (shared/, api/) and e2e/ (Playwright)
├── scripts/                # deploy.sh, dev-worker.sh
├── project_files/v1/       # this plan and tasks
├── index.html, vite.config.ts, vitest.config.ts, playwright.config.ts
├── wrangler.toml, tsconfig.json, eslint.config.js, .prettierrc
├── .gitignore
└── package.json
```

## Verification

1. `nvm use 22 && npm ci`
2. `npm run check` (typecheck, lint, unit tests with coverage at 90% line and branch on `shared/`
   and `api/`, then build).
3. `npm run test:e2e` (Firefox; starts the Worker with `--var DEPLOYMENT_STAGE:TEST` and dummy
   `--var` secrets).
4. Manual smoke test on real Spotify with two allowlisted Premium accounts in two desktop browsers:
   sign in, search, join booth, playback starts in both within about 2 seconds of each other, a
   vote skip works, playing Spotify on a phone shows the takeover banner and Resume here re-syncs,
   and a non-Premium account shows the Premium banner while chat still works.
5. `./scripts/deploy.sh`, then repeat step 4 against the production URL.

## Test Scenarios

E2E scenarios run against the fake Spotify provider and the no-op player adapter. Scenarios marked
(manual) need real Spotify.

- **E1**, sign in: TEST stage, no cookie → open `/`, sign in as "Ana" → room shows "Ana" in the
  header and the member list.
- **E2**, unauthenticated API: no cookie → `GET /api/me` → `401` with `UNAUTHENTICATED`.
- **E3**, search suggestions: signed in → type one character → no request; type "da" → after the
  debounce, up to 10 fixture suggestions appear; arrow down and Enter → the track appears in My
  queue.
- **E4**, queue limits: a queue holding a track → add the same track → error toast, queue
  unchanged; a queue at 50 tracks → add another → error toast.
- **E5**, queue reorder and remove: three tracks → move the third up, remove the first → the order
  updates and persists after reload.
- **E6**, first play: Ana has a queue → Join booth → Now playing shows her top track with "DJ: Ana";
  the track moves to the bottom of her queue.
- **E7**, rotation: Ana and Bia in the booth with queues, Ana playing → Ana skips → Bia's track
  plays; Bia skips → Ana's next track plays.
- **E8**, empty queue skipped: Ana's queue empty, Bia's not, Ana in the booth first → Bia's track
  plays.
- **E9**, silence and auto-resume: booth with no eligible DJ → Now playing shows silence; a DJ
  adds a track → it starts without further action.
- **E10**, vote skip: Ana DJing, Bia and Caio connected → Bia votes down → no skip (1 of 2 is a
  tie); Caio votes down → skipped, "Skipped by vote" in chat.
- **E11**, DJ cannot vote: Ana DJing → her vote buttons are disabled.
- **E12**, points: Ana DJing, Bia votes up → track skipped by Ana → leaderboard shows Ana with 1
  point.
- **E13**, chat: Ana sends "hi" → Bia sees it; an empty or 501-character message is rejected.
- **E14**, chat history: 3 messages posted → Caio connects → he sees all 3.
- **E15**, leave booth mid-track: Ana DJing, leaves the booth → her track keeps playing; afterwards
  the next DJ plays and Ana is no longer in the booth.
- **E16**, offline DJ removal: Ana in the booth closes her browser → her turn is skipped twice →
  she is removed from the booth; her queue is still there when she returns.
- **E17**, reconnect: Bia's socket drops → the client reconnects and the snapshot matches the
  room.
- **E18**, track end by alarm: a short fixture track plays → when its duration elapses, the next
  track starts and the leaderboard records the play.
- **E19**, logout: Log out → sign-in screen; `GET /api/me` returns `401`.
- **E24**, empty queue: a queue of tracks → Empty asks for a second click, then clears it; the
  button is disabled on an empty queue.
- **E25**, shuffle queue: a queue of twelve tracks → Shuffle changes the order and keeps every
  track.
- **E26**, thumbs-up badge: Bia gives the playing track a thumbs up → a badge appears on her row
  for everyone.
- **E20** (manual), synced playback: two Premium accounts → both hear the same track within about
  2 seconds; a late joiner starts mid-track.
- **E21** (manual), device takeover: play Spotify on a phone with the same account → banner
  appears; Resume here re-syncs.
- **E22** (manual), non-Premium: a free account signs in → Premium banner, chat and voting still
  work.
- **E23** (manual), unavailable track: a track not playable for one listener → that listener sees
  the unavailable banner and resumes at the next track.

## Implementation Order

```
Bootstrap
  -> Room reducer (shared/room)           \
  -> Data layer (D1 schema, repos)         > independent of each other, can interleave
  -> Auth and Spotify (crypto, provider)  /
  -> Room Durable Object (needs reducer + plays repo)
  -> HTTP routes (needs auth, provider, RoomDO)
  -> Front end (needs API + protocol)
  -> E2E scenarios
  -> Deployment script and Spotify setup docs
```

## Future Follow-ups

- **Mobile playback** through Spotify Connect remote control of the phone's Spotify app. Deferred
  because v1 targets desktop browsers.
- **Multiple rooms** with a lobby. Deferred because the group shares one room.
- **Moderation** (kick, mute). Deferred because the room is limited to five trusted friends.
