-- Existing immutable versions and exam snapshots are deliberately not rewritten.
ALTER TABLE question_versions ADD COLUMN structured_key jsonb;
ALTER TABLE question_versions ALTER COLUMN answer_key DROP NOT NULL;
ALTER TABLE question_versions ADD CONSTRAINT question_format_key CHECK ((
 (NOT (content ? 'kind') AND answer_key IS NOT NULL AND structured_key IS NULL)
 OR (
  content->>'kind' IN ('single_choice','multiple_choice','true_false','true_false_set','fill_blanks','short_answer','essay','file','artwork','matching')
  AND content->>'formatVersion' = '1'
  AND jsonb_typeof(content->'body') = 'object'
  AND structured_key IS NOT NULL AND jsonb_typeof(structured_key) = 'object'
  AND ((content->>'kind' = 'single_choice' AND answer_key IS NOT NULL)
       OR (content->>'kind' <> 'single_choice' AND answer_key IS NULL))
 )
) IS TRUE);
