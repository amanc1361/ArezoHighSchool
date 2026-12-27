ALTER TABLE academy_courses ADD COLUMN session_count integer NOT NULL DEFAULT 1 CHECK(session_count BETWEEN 1 AND 10000);
ALTER TABLE academy_courses ADD COLUMN session_fee bigint NOT NULL DEFAULT 10 CHECK(session_fee >= 10 AND session_fee % 10 = 0);
UPDATE academy_courses SET session_fee=fee;
ALTER TABLE academy_courses ADD CONSTRAINT academy_course_fee_matches_sessions CHECK(fee=session_count::bigint*session_fee);
