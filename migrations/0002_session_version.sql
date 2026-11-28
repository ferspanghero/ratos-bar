-- Sessions carry the user's session_version; bumping it (on logout) revokes every session at once.
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
