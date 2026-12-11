-- Additive: old published snapshots and full-credit policies remain unchanged.
ALTER TABLE exam_questions ALTER COLUMN answer_key DROP NOT NULL;
ALTER TABLE exam_questions ADD COLUMN structured_key jsonb;

UPDATE permissions SET implemented=true WHERE code='exams.accommodate';
