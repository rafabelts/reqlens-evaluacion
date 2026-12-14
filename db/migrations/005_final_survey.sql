CREATE TABLE final_surveys (
  participant_id text PRIMARY KEY REFERENCES participants (participant_id),
  questionnaire_version integer NOT NULL CHECK (questionnaire_version = 1),
  overall_satisfaction smallint NOT NULL CHECK (overall_satisfaction BETWEEN 1 AND 5),
  perceived_usefulness smallint NOT NULL CHECK (perceived_usefulness BETWEEN 1 AND 5),
  ease_of_use smallint NOT NULL CHECK (ease_of_use BETWEEN 1 AND 5),
  open_comment text NOT NULL DEFAULT '' CHECK (length(open_comment) <= 3000),
  submitted_at timestamptz NOT NULL DEFAULT now()
);
