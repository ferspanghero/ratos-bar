-- Each user's starred tracks (a personal list that can be queued again). The track is kept as the
-- JSON the room already uses, so the list needs no Spotify call to show.
CREATE TABLE starred (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  track_id   TEXT    NOT NULL,
  track_json TEXT    NOT NULL,
  starred_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, track_id)
);

-- The Spotify playlists the app keeps on each user's own account, found once and remembered.
CREATE TABLE user_playlists (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL CHECK (kind IN ('favorites', 'queue')),
  playlist_id TEXT    NOT NULL,
  PRIMARY KEY (user_id, kind)
);

-- Stored tokens predate the playlist and recently-played scopes. Revoking every session makes each
-- user sign in once more, which is when Spotify asks them for the new permissions.
UPDATE users SET session_version = session_version + 1;
