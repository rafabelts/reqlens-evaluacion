-- Keep historical responses, while allowing new profiles to omit this question.
ALTER TABLE participants DROP CONSTRAINT participants_check;
ALTER TABLE participants ALTER COLUMN llm_usage_purpose SET DEFAULT '';
