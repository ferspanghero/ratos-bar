# Backlog

Deferred work for Ratos Bar. The compliance items name the Spotify rule behind them (Developer Terms
version 10 and Developer Policy, both effective 15 May 2025) and what the app would need to follow it
more closely.

## Spotify compliance

| Rule | Requirement | What the app needs |
|---|---|---|
| Terms V.11 | Users see and agree to an end-user agreement with minimum terms: disclaimers on Spotify's behalf, no derivative works or reverse engineering, the developer is responsible, Spotify is a third-party beneficiary | A short Terms page and an "I agree" checkbox before "Sign in with Spotify" |
| Terms V.12 | A privacy policy shown before sign-up: what data is collected and how it is used and shared, cookies, how to get in touch | A privacy page linked from the sign-in screen |
| Terms V.8, Appendix A section 5 | An easy way to disconnect the Spotify account; delete that user's Spotify data within 5 days | A "Disconnect and delete my data" button that removes the user row, their tokens, and their plays |
| Terms IV.3 | Store Spotify content only as needed, never indefinitely | Drop track name and artists from play history; the leaderboard needs only votes and timestamps |
| Terms V.13 | Content from users (chat) needs a notice-and-takedown process | A line in the Terms page on how to report content |
| Policy II.4.1, II.5 | Attribute content to Spotify; show cover art and metadata during playback | A "Music from Spotify" attribution next to the player (cover art and metadata are already shown) |
| Terms IX.8.e | Spotify may suspend access or permissions unused for 90 days | No code: use the app at least once a quarter |
| Policy III.4, III.11 | Spotify asks that apps stay interactive rather than play one source to many listeners, and that they add their own value instead of copying Spotify's core experience | Nothing to build. Ratos Bar fits this by design: every friend listens on their own Premium account, and chat, votes, queues, and DJ turns are what it adds. It stays a small private room for friends |

## Features

| Feature | What it adds | Notes |
|---|---|---|
| Starred tracks and favorites playlist | A Starred tab next to Queue and Search; a star on queue rows, search results, and the now-playing header; starred tracks stay in a personal list that can be queued again, and each star also adds the track to a Spotify playlist named Ratos Bar Favorites on that user's account | Needs a per-user store (D1) and a Starred tab in the queue panel |
| Play history | A History tab in the right column listing what was played: art, title, artist, who DJed, and thumbs up and down counts | The plays table already records DJ, votes, and timing; it stores track name and artists, which the Spotify content-storage item above would change, so decide the two together |
| Export | The Export button under the queue (queue or history to a Spotify playlist) | Left out of the first layout on purpose |
| Ratos Bar Queue playlist | Every track added to a queue is also appended to a Spotify playlist named Ratos Bar Queue, so the room's songs can be replayed in Spotify | Needs playlist scopes (everyone signs in again) and a decision on whose account owns it: each user's own is simplest. Check the playlist endpoints in Development Mode (they moved from `/tracks` to `/items` in February 2026). It also stores track data, so read it with the Spotify content-storage item above |
| Quote and mention in chat | Reply to a message by quoting it, and type @name to mention a rat (with a name picker); mentions are highlighted for the person named | The chat message carries only text today, so quotes and mentions need a small message-format extension in the reducer |
| Recently played tab | A tab to the right of Search listing tracks the signed-in user recently played on their own Spotify account, so they can queue them again | Needs the `user-read-recently-played` scope (everyone signs in again) and a check that the endpoint is still available in Development Mode |
| Search preview | A preview button on search results so a track can be heard before queueing | Must not touch the room's audio: use a separate player; check whether Spotify still returns preview clips (the `preview_url` field was cut back for new apps) |
| Album in search tooltip | Hovering a search result shows the album name | `Track.album` is already carried; only the row needs a title |
| Random suggestion from taste | A "suggest a track" button that picks something from the user's own taste profile (top artists and tracks) | Check which taste endpoints Development Mode still allows (recommendations and audio features were closed to new apps in late 2024; verify before designing) |
| GIFs in chat | A GIF picker in the compose bar | Needs a GIF provider key and a content check; also revisit the chat takedown note in the compliance items |
| Clickable links in chat | URLs in chat messages render as links that open in a new tab | Render only `http`/`https` URLs, with `rel="noopener noreferrer"`; build React elements, never inject HTML |
| Chat name colors and pictures | Each chat author gets a color and a small avatar so people are easy to tell apart | Pure UI; avatars and a per-user color are already available in the snapshot data |
| More avatars | Beyond the Spotify photo: rat avatars to pick from | Photos already show in the DJ row, roster, and top bar |
| Every Noise integration | Link a playing track's artist or genre to everynoise.com, the genre map built on Spotify data | Linking out is simple; embedding or scraping needs a check against Spotify's terms on retrieving content |


## Layout review follow-ups

From the independent review of the three-column layout. None are Critical; the first is the one to do first. The security audit has not yet been run over the avatar header change (`x-room-user-avatar`).

| Item | Fix |
|---|---|
| Chat jumps to the bottom on every message even while reading older lines | Scroll only when the log was already near the bottom |
| Empty's "Sure?" can stay armed after the queue empties on its own; its aria-label differs from the visible text | Reset on queue length change plus a short timeout; align the label |
| Avatar URL: no length cap (the socket attachment is small) and `/api/me` does not apply the https check | Validate once at sign-in: https only, a host allowlist such as the Spotify image host, and a length cap |
| An avatar that failed once never recovers when its URL changes | Key the component on the URL |
| Cheese board shows "No cheese yet" while loading, can show stale rows, and offline rats lack avatars | Loading state, cancel stale fetches, return avatars from the leaderboard API |
| Search tab: loading and failed states read as "type at least two letters"; combobox ARIA is incomplete; the query is lost on tab switch | Add the states and wire `aria-activedescendant`; keep the tab mounted |
| Tabs have no tabpanel wiring or arrow-key support; the phone nav uses page semantics | Add tabpanel and roving focus; use `aria-pressed` |
| Offline state is shown only by a dot; the phone hides the signed-in name from screen readers | Visible "Reconnecting..." text; hide the name visually only |
| The Firefox flex workaround (label spans) is uncommented and misses Log out, Send, and Resume here | One comment in the stylesheet; wrap the three |
| Chat icons are guessed from message text (a track named "I left the booth" gets the wrong icon) | Give system messages a kind set in the reducer |
| Vote counts and the DJ pill are color-only or hidden from screen readers | Describe the counts; add visually hidden text |
| Code comments still say "clock and id generator" and "only the viewer's own vote" | Reword (the context also has `random`; `upVoters` is public) |
| Tests: one test does two acts; no test loads stored room state without avatars; the avatar header decode is untested | Split, add the two tests |
