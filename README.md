# Ratos Bar

A private listening room for a small group of friends. Everyone hears the same Spotify track at the
same moment, friends take turns as DJs from their own queues, and the room chats and votes on what
is playing. It runs as a single Cloudflare Worker.

![The Ratos Bar room: the queue on the left, the stage with chat in the middle, votes and the roster on the right](resources/room.png)

> Ratos Bar is an independent hobby project and is not affiliated with or endorsed by Spotify. It
> plays music through each listener's own Spotify Premium account and is meant for private use by a
> few friends, within Spotify's developer terms.

## How It Works

1. Each friend signs in with their own Spotify account (Spotify Premium is needed to listen).
2. Friends build a personal queue with type-ahead Spotify search, their starred tracks, or what they recently played.
3. DJs join the booth and take turns: each turn plays the top track of the next DJ's queue, which then moves to the bottom of it.
4. Every listener's browser plays the track through the Spotify Web Playback SDK, started at the
   room's position and kept in sync by the server.
5. Listeners chat and vote. Each thumbs up earns the DJ a point; when more than half of the other
   connected listeners vote thumbs down, the track is skipped.

```
browser (SPA + Spotify player) ⇄ WebSocket ⇄ room Durable Object → D1 (users, tokens, play history, stars)
```

## Features

### The room
- One shared room with a DJ booth of up to five seats, rotating in join order.
- Personal queues (search, add, move to top, remove, empty, shuffle) that survive leaving the booth
  and disconnecting.
- Starred tracks and recently played tracks, each with its own tab; starring also adds the track to a
  private "Ratos Bar Favorites" playlist, and every queued track is added to a private "Ratos Bar
  Queue" playlist, both on the user's own Spotify account.
- Previews: a play button on the album art in the Queue, Search, Starred and Recent tabs plays a
  30-second snippet of the real track through your own Spotify player, only for you. The room pauses on
  your device meanwhile and comes back when the snippet ends or you press Sync.
- Chat with recent history and system lines for booth changes, skips, and each new track; links are
  clickable, a reply can quote an earlier line, `@name` mentions (with a name picker) highlight the line for the rat named, and each author has a name color and avatar.
- A play history tab listing what was played, who DJed, and the thumbs counts.
- Avatars for everyone, a badge on each rat that gave the current track a thumbs up, and a vote dial
  whose needle leans with the room.
- All-time cheese board of DJ points.
- A three-column layout on desktop (queue, stage, votes and rats) that becomes one panel at a time
  on a phone.
- Radio semantics: nobody pauses the room for everyone; volume is local.

### Room rules
The full rule table (rotation, offline DJs, vote majority, limits) lives in the
[v1 plan](project_files/v1/plan.md#room-rules).

## Tech Stack

| Layer | Choice |
|---|---|
| Hosting | Cloudflare Workers (static assets + API on one origin) |
| API | Hono |
| Live room | One Durable Object with hibernatable WebSockets and alarms |
| Database | Cloudflare D1 |
| Front end | React + Vite |
| Music | Spotify Web API (OAuth with PKCE, search, playlists, recently played) and Web Playback SDK |
| Tests | Vitest (unit, coverage gate) and Playwright (Firefox E2E) |

## Spotify Constraints

| Constraint | Effect |
|---|---|
| Development Mode allows five allowlisted Spotify accounts per app | The room is for up to five Spotify users, you included |
| The app owner needs an active Premium subscription | If it lapses, sign-in and playback stop for everyone |
| The Web Playback SDK needs Premium and a desktop browser | Phone users and free accounts can chat, vote, and DJ, but hear nothing |
| Redirect URIs must be HTTPS or a loopback IP | Local development runs on `127.0.0.1`, never `localhost` |

## Getting Started

### Prerequisites

- Node.js 22 or newer
- A Secret Service keyring with `secret-tool` (package `libsecret-tools`) and `openssl`
- A Cloudflare account (the Workers Free plan is enough)
- A Spotify Premium account to own the Spotify app

### Spotify Developer Dashboard

1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) and
   enable **Web API** and **Web Playback SDK**.
2. Add these Redirect URIs:
   - `http://127.0.0.1:5173/api/auth/callback` (local development)
   - `https://ratos-bar.<your-subdomain>.workers.dev/api/auth/callback` (production; the deploy
     script prints the exact URL)
3. Under **User Management**, add each friend's name and Spotify account email.
4. Copy the app's Client ID and Client Secret.

### Setup

```bash
npm install
secret-tool store --label='Ratos Bar Spotify client id' service ratos-bar key spotify_client_id
secret-tool store --label='Ratos Bar Spotify client secret' service ratos-bar key spotify_client_secret
```

Secrets live in the desktop keyring (Secret Service): paste each value at the hidden prompt. The
local session and token-encryption keys are generated into the keyring the first time
`npm run dev:worker` runs.

### Usage

Run the two dev servers in separate terminals:

```bash
npm run dev:worker                       # Worker + local D1 + room on 127.0.0.1:8787, secrets from the keyring
npm run dev                              # SPA on 127.0.0.1:5173, proxies /api to the Worker
```

Open `http://127.0.0.1:5173` (the loopback IP, so the Spotify redirect matches), sign in, and click
**Start listening**.

### Removing a friend

Remove them under **User Management** in the Spotify dashboard, then revoke their sessions:

```bash
npx wrangler d1 execute ratos-bar --remote \
  --command "UPDATE users SET session_version = session_version + 1 WHERE display_name = 'Their Name'"
```

Their already-open tab stays connected until it reconnects (a reload or the next deploy); after
that they cannot get back in. Logging out does the same for your own account, and also
disconnects your open tabs immediately.

## Project Structure

```
api/              # Worker: routes, auth, Spotify providers, repositories, room Durable Object
shared/           # Pure logic shared by Worker and SPA: room rules, protocol, playback sync
src/              # React SPA
migrations/       # D1 schema
public/           # Static files copied into the build (security headers, favicon)
resources/        # Screenshot used in this README
scripts/          # Deploy and dev-server scripts
tst/              # Unit tests (shared/, api/) and Playwright E2E (e2e/)
project_files/    # Versioned plans and task lists
```

## Tests

```bash
npm run check                            # typecheck, lint, unit tests with coverage gate, build
npm run test                             # unit tests only
npm run test:e2e                         # Playwright E2E (Firefox)
```

The E2E run starts its own Worker forced into the TEST stage, which swaps in a fake Spotify provider
and test-only routes, so it never touches your Spotify account. It needs ports 8787 and 5173 free.
End-to-end scenarios, including the manual checks that need real Spotify, are listed in the
[v1 plan](project_files/v1/plan.md#test-scenarios).

## Deployment

```bash
./scripts/deploy.sh
```

Safe to re-run. It logs in to Cloudflare when needed, creates the D1 database on first run, runs
the check gate, applies migrations, deploys, and sets any missing secrets: it generates the
production session and encryption keys straight into Cloudflare's secret store, and copies the
Spotify client id and secret from the keyring (prompting with hidden input if they are missing).

After the first deploy:

1. Add the printed `…/api/auth/callback` URL as a Redirect URI in the Spotify app settings.
2. Put **Cloudflare Access** in front of the app so only your friends can reach it: Worker →
   Settings → Domains & Routes → workers.dev → **Enable Cloudflare Access**, then allow their
   emails. They get a one-time email code before the app loads, which also covers the API and the
   room's WebSocket.

To change a production secret later, pipe it from the keyring:

```bash
secret-tool lookup service ratos-bar key spotify_client_secret | npx wrangler secret put SPOTIFY_CLIENT_SECRET
```

> Never set `DEPLOYMENT_STAGE` on the deployed Worker. Never rotate `TOKEN_ENC_KEY` without
> expecting everyone to sign in again: stored Spotify tokens become unreadable.

## License

[MIT](LICENSE)
