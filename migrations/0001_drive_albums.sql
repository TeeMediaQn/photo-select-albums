CREATE TABLE IF NOT EXISTS drive_albums (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    album_name TEXT NOT NULL,
    share_key TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))),
    allow_save INTEGER NOT NULL DEFAULT 0 CHECK (allow_save IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TEXT,
    UNIQUE (owner_key, folder_id)
);

CREATE INDEX IF NOT EXISTS drive_albums_owner_created
    ON drive_albums (owner_key, created_at DESC, id DESC);
