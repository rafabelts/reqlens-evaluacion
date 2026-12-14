-- Preserve unanswered ratings in legacy questionnaires instead of inventing a score.
ALTER TABLE scenario_feedback ADD COLUMN satisfaction smallint;
ALTER TABLE scenario_feedback DROP CONSTRAINT scenario_feedback_questionnaire_version_check;
ALTER TABLE scenario_feedback ADD CONSTRAINT scenario_feedback_version_rating_check CHECK (
  (questionnaire_version = 1 AND satisfaction IS NULL) OR
  (questionnaire_version = 2 AND satisfaction IS NOT NULL AND satisfaction BETWEEN 1 AND 5)
);
