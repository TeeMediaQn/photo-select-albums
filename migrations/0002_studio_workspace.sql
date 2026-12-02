ALTER TABLE studios ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE admin_users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
CREATE TABLE workspace_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_key TEXT NOT NULL,
    kind TEXT NOT NULL,
    body TEXT NOT NULL
);
CREATE INDEX workspace_records_owner ON workspace_records(owner_key, kind, id);
CREATE TABLE workspace_settings (
    owner_key TEXT NOT NULL,
    kind TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY(owner_key, kind)
);
CREATE TRIGGER studio_password_changed AFTER UPDATE OF password_hash ON studios
WHEN OLD.password_hash <> NEW.password_hash
BEGIN
    UPDATE studios SET session_version = session_version + 1 WHERE id = NEW.id;
END;
CREATE TRIGGER admin_password_changed AFTER UPDATE OF password_hash ON admin_users
WHEN OLD.password_hash <> NEW.password_hash
BEGIN
    UPDATE admin_users SET session_version = session_version + 1 WHERE id = NEW.id;
END;
ALTER TABLE admin_users ADD COLUMN phone TEXT;
ALTER TABLE admin_users ADD COLUMN logo_url TEXT;
ALTER TABLE workspace_records ADD COLUMN legacy_key TEXT;
CREATE TABLE workspace_imports(owner_key TEXT NOT NULL, kind TEXT NOT NULL, legacy_key TEXT NOT NULL, PRIMARY KEY(owner_key,kind,legacy_key));
CREATE TRIGGER record_imported AFTER INSERT ON workspace_records WHEN NEW.legacy_key IS NOT NULL
BEGIN
    INSERT INTO workspace_imports VALUES(NEW.owner_key,NEW.kind,NEW.legacy_key);
END;
CREATE TABLE staff_accounts(id INTEGER PRIMARY KEY AUTOINCREMENT,owner_key TEXT NOT NULL,name TEXT NOT NULL,email TEXT UNIQUE COLLATE NOCASE NOT NULL,phone TEXT,password_hash TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'active',session_version INTEGER NOT NULL DEFAULT 0);
CREATE TRIGGER staff_password_changed AFTER UPDATE OF password_hash ON staff_accounts WHEN OLD.password_hash <> NEW.password_hash
BEGIN UPDATE staff_accounts SET session_version=session_version+1 WHERE id=NEW.id; END;
ALTER TABLE staff_accounts ADD COLUMN logo_url TEXT;
