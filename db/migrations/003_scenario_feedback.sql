CREATE TABLE scenario_feedback (
  case_run_id uuid PRIMARY KEY REFERENCES case_runs (case_run_id),
  questionnaire_version integer NOT NULL CHECK (questionnaire_version = 1),
  principal_difficulty text NOT NULL CHECK (length(btrim(principal_difficulty)) BETWEEN 1 AND 3000),
  submitted_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION validate_scenario_feedback() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE run case_runs%ROWTYPE;
BEGIN
  SELECT * INTO run FROM case_runs WHERE case_run_id = NEW.case_run_id;
  IF NOT FOUND OR run.status <> 'completed' OR run.scenario_id = 'PRACTICE-001' THEN
    RAISE EXCEPTION 'El cuestionario requiere un escenario de evaluación completado';
  END IF;
  IF NEW.submitted_at < run.finish_timestamp THEN
    RAISE EXCEPTION 'El cuestionario no puede preceder a la entrega';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER scenario_feedback_integrity BEFORE INSERT OR UPDATE ON scenario_feedback
  FOR EACH ROW EXECUTE FUNCTION validate_scenario_feedback();
