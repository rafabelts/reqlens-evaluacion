-- Structured snapshots use stable IDs to distinguish edits from additions.
CREATE FUNCTION valid_requirements(items jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(items) = 'array' THEN
    NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(items) item
      WHERE jsonb_typeof(item) IS DISTINCT FROM 'object'
         OR jsonb_typeof(item->'id') IS DISTINCT FROM 'string'
         OR coalesce(btrim(item->>'id'), '') = ''
         OR jsonb_typeof(item->'text') IS DISTINCT FROM 'string'
         OR coalesce(btrim(item->>'text'), '') = ''
    ) AND (SELECT count(*) = count(DISTINCT item->>'id') FROM jsonb_array_elements(items) item)
  ELSE false END;
$$;

CREATE TABLE participant_allocation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  next_number integer NOT NULL CHECK (next_number > 0)
);
INSERT INTO participant_allocation (singleton, next_number) VALUES (true, 1);

CREATE TABLE participants (
  participant_id text PRIMARY KEY CHECK (participant_id ~ '^P[0-9]{3,}$'),
  request_id uuid NOT NULL UNIQUE,
  study_group text NOT NULL CHECK (study_group IN ('A', 'B')),
  semester smallint NOT NULL CHECK (semester BETWEEN 1 AND 20),
  ears_experience text NOT NULL CHECK (ears_experience IN ('Never', 'Sometimes', 'Frequently', 'Daily')),
  requirements_experience smallint NOT NULL CHECK (requirements_experience BETWEEN 1 AND 5),
  llm_usage text NOT NULL CHECK (llm_usage IN ('Never', 'Sometimes', 'Frequently', 'Daily')),
  llm_usage_purpose text NOT NULL CHECK (length(llm_usage_purpose) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (llm_usage = 'Never' OR length(btrim(llm_usage_purpose)) > 0)
);
CREATE INDEX participants_group_idx ON participants (study_group);

CREATE TABLE scenarios (
  scenario_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  title text NOT NULL,
  instructions text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scenario_id, version)
);

CREATE TABLE case_runs (
  case_run_id uuid PRIMARY KEY,
  participant_id text NOT NULL REFERENCES participants (participant_id),
  scenario_id text NOT NULL,
  scenario_version integer NOT NULL,
  attempt_number integer NOT NULL DEFAULT 1 CHECK (attempt_number > 0),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
  start_timestamp timestamptz NOT NULL,
  finish_timestamp timestamptz,
  accepted_generation_id uuid,
  final_student_output text,
  final_requirements jsonb,
  requirements_edited integer CHECK (requirements_edited >= 0),
  requirements_deleted integer CHECK (requirements_deleted >= 0),
  requirements_added integer CHECK (requirements_added >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (scenario_id, scenario_version) REFERENCES scenarios (scenario_id, version),
  UNIQUE (participant_id, scenario_id, scenario_version, attempt_number),
  CHECK (finish_timestamp IS NULL OR finish_timestamp >= start_timestamp),
  CHECK (final_requirements IS NULL OR valid_requirements(final_requirements)),
  CHECK (status <> 'completed' OR (
    finish_timestamp IS NOT NULL AND accepted_generation_id IS NOT NULL AND
    final_student_output IS NOT NULL AND final_requirements IS NOT NULL AND
    requirements_edited IS NOT NULL AND requirements_deleted IS NOT NULL AND requirements_added IS NOT NULL
  )),
  CHECK (status <> 'in_progress' OR finish_timestamp IS NULL)
);
CREATE INDEX case_runs_scenario_idx ON case_runs (scenario_id, scenario_version);
CREATE INDEX case_runs_status_idx ON case_runs (status);

CREATE TABLE generations (
  generation_id uuid PRIMARY KEY,
  case_run_id uuid NOT NULL REFERENCES case_runs (case_run_id),
  generation_number integer NOT NULL CHECK (generation_number > 0),
  request_id uuid NOT NULL UNIQUE,
  model_id text NOT NULL,
  model_version text NOT NULL,
  prompt_version text NOT NULL,
  prompt_text text NOT NULL,
  model_config jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(model_config) = 'object'),
  status text NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
  generation_started_at timestamptz NOT NULL,
  generation_completed_at timestamptz,
  original_model_output text,
  requirements jsonb,
  requirements_generated integer GENERATED ALWAYS AS (jsonb_array_length(requirements)) STORED,
  error_message text,
  UNIQUE (case_run_id, generation_number),
  UNIQUE (case_run_id, generation_id),
  CHECK (requirements IS NULL OR valid_requirements(requirements)),
  CHECK (generation_completed_at IS NULL OR generation_completed_at >= generation_started_at),
  CHECK ((status = 'running' AND generation_completed_at IS NULL) OR
         (status IN ('completed', 'failed') AND generation_completed_at IS NOT NULL)),
  CHECK (status <> 'completed' OR (original_model_output IS NOT NULL AND requirements IS NOT NULL)),
  CHECK (status <> 'failed' OR error_message IS NOT NULL)
);
-- A run can only accept a generation that belongs to that same run.
ALTER TABLE case_runs ADD CONSTRAINT accepted_generation_belongs_to_run
  FOREIGN KEY (case_run_id, accepted_generation_id) REFERENCES generations (case_run_id, generation_id);

CREATE FUNCTION protect_generation_output() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Las generaciones finalizadas son inmutables';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER immutable_generation BEFORE UPDATE OR DELETE ON generations
  FOR EACH ROW EXECUTE FUNCTION protect_generation_output();

CREATE FUNCTION validate_completed_run() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE baseline generations%ROWTYPE;
BEGIN
  IF NEW.status = 'completed' THEN
    SELECT * INTO baseline FROM generations
      WHERE case_run_id = NEW.case_run_id AND generation_id = NEW.accepted_generation_id;
    IF NOT FOUND OR baseline.status <> 'completed' THEN
      RAISE EXCEPTION 'El resultado final debe aceptar una generación completada de esta ejecución';
    END IF;
    IF NEW.finish_timestamp < baseline.generation_completed_at THEN
      RAISE EXCEPTION 'La finalización no puede preceder a la generación aceptada';
    END IF;
    IF NOT valid_requirements(NEW.final_requirements) OR NEW.final_requirements IS NULL THEN
      RAISE EXCEPTION 'El resultado final requiere una lista de requerimientos con identificadores únicos';
    END IF;
    -- Counts describe the final difference, not the number of editing actions.
    SELECT count(*)::int INTO NEW.requirements_edited
      FROM jsonb_array_elements(baseline.requirements) original
      JOIN jsonb_array_elements(NEW.final_requirements) final ON original->>'id' = final->>'id'
      WHERE original->>'text' IS DISTINCT FROM final->>'text';
    SELECT count(*)::int INTO NEW.requirements_deleted
      FROM jsonb_array_elements(baseline.requirements) original
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.final_requirements) final WHERE final->>'id' = original->>'id');
    SELECT count(*)::int INTO NEW.requirements_added
      FROM jsonb_array_elements(NEW.final_requirements) final
      WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(baseline.requirements) original WHERE original->>'id' = final->>'id');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER completed_run_integrity BEFORE INSERT OR UPDATE ON case_runs
  FOR EACH ROW EXECUTE FUNCTION validate_completed_run();

-- Analysis export: preserve first successful output as well as the editing baseline.
CREATE VIEW case_evaluation_results AS
SELECT r.*, p.study_group,
       first_generation.generation_completed_at AS generation_timestamp,
       first_generation.original_model_output,
       baseline.original_model_output AS baseline_model_output,
       baseline.requirements_generated,
       (SELECT count(*)::int FROM generations g WHERE g.case_run_id = r.case_run_id AND g.generation_number > 1) AS regeneration_count,
       EXTRACT(EPOCH FROM (r.finish_timestamp - r.start_timestamp)) AS total_duration_seconds
FROM case_runs r
JOIN participants p USING (participant_id)
LEFT JOIN generations baseline ON baseline.generation_id = r.accepted_generation_id
LEFT JOIN LATERAL (
  SELECT generation_completed_at, original_model_output FROM generations g
  WHERE g.case_run_id = r.case_run_id AND g.status = 'completed'
  ORDER BY g.generation_number LIMIT 1
) first_generation ON true;
