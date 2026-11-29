-- Cover art for the play history list. Nullable: plays recorded before this column have none.
ALTER TABLE plays ADD COLUMN image_url TEXT;
