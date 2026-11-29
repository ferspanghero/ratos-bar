# Backlog

Deferred work for Ratos Bar.

## Features

| Feature | What it adds | Notes |
|---|---|---|
| Export | The Export button under the queue (queue or history to a Spotify playlist; the Ratos Bar Queue and Favorites playlists already exist) | Left out of the first layout on purpose |
| Mentions in chat | Type @name to mention a rat (with a name picker); mentions are highlighted for the person named | Quotes are done; a mention needs a small extension of the chat message format in the reducer |
| Random suggestion from taste | A "suggest a track" button that picks something from the user's own taste profile (top artists and tracks) | Check which taste endpoints Development Mode still allows (recommendations and audio features were closed to new apps in late 2024; verify before designing) |
| GIFs in chat | A GIF picker in the compose bar | Needs a GIF provider key and a content check; also revisit the chat takedown note in the compliance items |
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
