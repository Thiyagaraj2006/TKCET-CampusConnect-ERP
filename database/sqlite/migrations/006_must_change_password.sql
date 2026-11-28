-- 006_must_change_password.sql
-- Tracks whether a user created/reset with a temporary password must change it on first login.

ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
