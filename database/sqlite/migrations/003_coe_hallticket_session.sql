-- 003_coe_hallticket_session.sql
-- Adds session (FN/AN) to exam schedules and exam_id linking for Hall Tickets

ALTER TABLE exam_schedules ADD COLUMN session TEXT DEFAULT 'FN';
ALTER TABLE certificates ADD COLUMN exam_id INTEGER REFERENCES exams(id) ON DELETE SET NULL;
