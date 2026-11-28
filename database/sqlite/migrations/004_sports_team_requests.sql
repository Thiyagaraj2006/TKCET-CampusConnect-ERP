-- 004_sports_team_requests.sql
-- Adds approval status (Pending/Approved/Rejected) to student team join requests

ALTER TABLE team_players ADD COLUMN status TEXT NOT NULL DEFAULT 'Approved';
