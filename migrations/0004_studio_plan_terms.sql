ALTER TABLE studios ADD COLUMN plan_expires_at INTEGER;

INSERT INTO plans (id, name, price, storage_limit_mb, max_albums, is_default)
VALUES ('annual', 'Gói 1 năm', 0, 0, 9999, 1), ('trial', 'Dùng thử 14 ngày', 0, 0, 9999, 0)
ON CONFLICT(id) DO NOTHING;

-- Give existing studios a full term from rollout rather than expiring old accounts.
UPDATE studios
SET plan_id = 'annual', plan_expires_at = unixepoch('now', '+1 year')
WHERE plan_expires_at IS NULL;
