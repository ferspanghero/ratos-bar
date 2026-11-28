# v1 Tasks: Ratos Bar

## Bootstrap

- [x] **BOOT_1** `package.json` (Node 22+), scripts, dependencies, `tsconfig.json`, `.gitignore`
- [x] **BOOT_2** `wrangler.toml` with assets, `run_worker_first`, D1 `DB`, Durable Object `ROOM` (`RoomDO`, SQLite migration), observability
- [x] **BOOT_3** `vite.config.ts` on `127.0.0.1:5173` proxying `/api` and WebSocket upgrades to `127.0.0.1:8787`
- [x] **BOOT_4** Vitest config (node project, 90% line and branch on `shared/` and `api/`, `src/` excluded), ESLint, Prettier
- [x] **BOOT_5** Local secrets setup (`scripts/dev-worker.sh`, keyring) and `DEPLOYMENT_STAGE`

## Room Reducer

- [x] **ROOM_1** `shared/room/types.ts`: Track, Member, NowPlaying, RoomState, ChatMessage, RoomEvent, Effect
- [x] **ROOM_2** `shared/room/protocol.ts`: message types and `parseClientMessage` with validation tests
- [x] **ROOM_3** Injectable id generator (supplied through the reducer context rather than a separate module)
- [x] **ROOM_4** Reducer: connect and disconnect with per-user connection counts
- [x] **ROOM_5** Reducer: queue add, remove, move (50 limit, no duplicate URI, boundary indexes)
- [x] **ROOM_6** Reducer: booth join and leave (max five, join order, leaving keeps the current track playing)
- [x] **ROOM_7** Reducer: start, advance, eligibility, solo DJ, silence and auto-resume, `scheduleAlarm` effect
- [x] **ROOM_8** Reducer: offline DJ skip and removal after two consecutive missed turns, reset on a successful turn
- [x] **ROOM_9** Reducer: votes (set, change, clear, DJ cannot vote, reset on track change) and majority skip with tie boundary
- [x] **ROOM_10** Reducer: DJ skip, alarm with stale `playId` ignored, `recordPlay` effect with ups, downs, end reason
- [x] **ROOM_11** Reducer: chat validation (trim, 1 to 500 characters), 200-message cap, system lines
- [x] **ROOM_12** `shared/room/snapshot.ts`: per-recipient snapshot (own vote, own queue, tallies, other queue lengths)

## Data Layer

- [x] **DATA_1** `migrations/0001_init.sql` with `users`, `spotify_tokens`, `plays`
- [x] **DATA_2** better-sqlite3 D1 test shim
- [x] **DATA_3** `usersRepo` (`upsertBySpotifyId`, `findById`) with tests
- [x] **DATA_4** `tokensRepo` (`save`, `findByUserId`) with tests
- [x] **DATA_5** `playsRepo` (`insert`, `leaderboard` ordering) with tests

## Auth and Spotify

- [x] **AUTH_1** `api/crypto.ts`: HMAC sign and verify, AES-GCM encrypt and decrypt, PKCE, with tests
- [x] **AUTH_2** `api/log.ts` structured logging and the error envelope with `app.onError`
- [x] **AUTH_3** `SpotifyProvider` interface, `real.ts` (mocked `fetch` tests), `fake.ts`
- [x] **AUTH_4** Verify single-track lookup in Development Mode (`GET /tracks/{id}` is available; `getTrack` is used)
- [x] **AUTH_5** `api/services/tokens.ts`: cached access token, refresh under 60 seconds, rotated refresh token, `invalid_grant`
- [x] **AUTH_6** Middleware `requireUser` and `requireOrigin` with tests
- [x] **AUTH_7** Routes `GET /api/auth/login`, `GET /api/auth/callback` (state check), `POST /api/auth/logout`, `GET /api/me`
- [x] **AUTH_8** TEST-only `POST /api/test/login`, mounted only when `DEPLOYMENT_STAGE=TEST`

## Room Durable Object and Routes

- [x] **DO_1** Hand-rolled fake Durable Object context for tests (sockets with attachments, storage, alarm)
- [x] **DO_2** `RoomDO.fetch` upgrade, `connect` event, `chat.history`
- [x] **DO_3** `webSocketMessage`, `webSocketClose`, `webSocketError`, typed `error` replies
- [x] **DO_4** Effect executor: per-recipient broadcast, alarm scheduling, play recording with one retry
- [x] **DO_5** `alarm` handler and member rebuild after hibernation
- [x] **DO_6** `queueAdd` RPC
- [x] **DO_7** Route `GET /api/room/ws` (session, Origin, identity headers, forward to `ROOM`)
- [x] **DO_8** Routes `GET /api/spotify/token`, `GET /api/search`, `POST /api/queue`, `GET /api/leaderboard`

## Front End

- [x] **UI_1** `App.tsx`, `lib/api.ts`, `SignIn`
- [x] **UI_2** `lib/roomSocket.ts`: reconnect with backoff, clock offset
- [x] **UI_3** `lib/player.ts`: `PlayerAdapter` with Spotify and no-op implementations, sync and drift correction
- [x] **UI_4** `NowPlaying` with votes and DJ skip
- [x] **UI_5** `Booth`
- [x] **UI_6** `MyQueue` with debounced search suggestions and keyboard navigation
- [x] **UI_7** `Chat`
- [x] **UI_8** `Leaderboard`
- [x] **UI_9** `ListenBar`: Start listening, volume, banners (Premium, unavailable track, device takeover)

## Layout and Queue Tools

- [x] **LAY_1** Queue Empty and Shuffle as reducer events with an injected `random` (`queue.clear`, `queue.shuffle`)
- [x] **LAY_2** Avatars through the socket identity (`x-room-user-avatar`, https only) into members and booth seats
- [x] **LAY_3** Snapshot `upVoters` for the thumbs-up badges
- [x] **LAY_4** `shared/display.ts` (time text, dial angle, initials, chat icons)
- [x] **LAY_5** Three-column room: queue panel (Queue and Search tabs, Empty, Shuffle), stage (now playing, DJs, chat), votes dial and rats roster with cheese board
- [x] **LAY_6** Phone layout with a Queue, Room, Rats switcher

## Test Scenarios

- [x] **E1** Sign in
- [x] **E2** Unauthenticated API
- [x] **E3** Search suggestions
- [x] **E4** Queue limits
- [x] **E5** Queue reorder and remove
- [x] **E6** First play
- [x] **E7** Rotation
- [x] **E8** Empty queue skipped
- [x] **E9** Silence and auto-resume
- [x] **E10** Vote skip
- [x] **E11** DJ cannot vote
- [x] **E12** Points
- [x] **E13** Chat
- [x] **E14** Chat history
- [x] **E15** Leave booth mid-track
- [x] **E16** Offline DJ removal
- [x] **E17** Reconnect
- [x] **E18** Track end by alarm
- [x] **E19** Logout
- [x] **E24** Empty queue
- [x] **E25** Shuffle queue
- [x] **E26** Thumbs-up badge
- [ ] **E20** (manual) Synced playback
- [ ] **E21** (manual) Device takeover
- [ ] **E22** (manual) Non-Premium
- [ ] **E23** (manual) Unavailable track

## Deployment

- [x] **DEP_1** `scripts/deploy.sh` (Node 22 check, login, D1, migrations, secrets, deploy)
- [x] **DEP_2** Spotify Developer Dashboard setup steps in the README (app, redirect URIs, User Management)
