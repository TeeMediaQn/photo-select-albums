CREATE TABLE IF NOT EXISTS drive_album_selections (
    album_id INTEGER PRIMARY KEY REFERENCES drive_albums(id) ON DELETE CASCADE,
    records TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS drive_album_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    album_id INTEGER NOT NULL REFERENCES drive_albums(id) ON DELETE CASCADE,
    photo_id TEXT NOT NULL,
    author TEXT NOT NULL,
    comment_text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS drive_album_comments_lookup ON drive_album_comments(album_id, photo_id, id);
CREATE TABLE IF NOT EXISTS workspace_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS workspace_notifications_owner ON workspace_notifications(owner_key, id);
CREATE TABLE IF NOT EXISTS workspace_chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_key TEXT NOT NULL,
    studio_slug TEXT NOT NULL DEFAULT '',
    sender_type TEXT NOT NULL DEFAULT 'guest',
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS workspace_chat_conversation ON workspace_chat(conversation_key, id);
