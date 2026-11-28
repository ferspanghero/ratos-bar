-- Ratos Bar schema. Timestamps are epoch milliseconds.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  spotify_id    TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  avatar_url    TEXT,
  created_at    INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);

-- Spotify OAuth tokens, AES-GCM encrypted at rest.
CREATE TABLE spotify_tokens (
  user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_enc TEXT    NOT NULL,
  access_token_enc  TEXT    NOT NULL,
  access_expires_at INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

-- Finished plays. The leaderboard is SUM(ups) per DJ over this table.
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
