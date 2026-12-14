CREATE TABLE sandbox_sessions (
  session_id uuid PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  alias text NOT NULL CHECK (char_length(alias) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sandbox_runs (
  run_id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES sandbox_sessions(session_id),
  description text NOT NULL CHECK (char_length(description) BETWEEN 50 AND 10000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'generating', 'generated', 'saved')),
  current_request_id uuid,
  generation_count integer NOT NULL DEFAULT 0 CHECK (generation_count >= 0),
  requirements jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requirements IS NULL OR valid_requirements(requirements))
);
CREATE INDEX sandbox_runs_session_idx ON sandbox_runs(session_id, created_at DESC);

CREATE TABLE sandbox_generations (
  generation_id uuid PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES sandbox_runs(run_id),
  request_id uuid NOT NULL UNIQUE,
  generation_number integer NOT NULL CHECK (generation_number > 0),
  original_model_output text NOT NULL,
  requirements jsonb NOT NULL CHECK (valid_requirements(requirements)),
  model_id text NOT NULL,
  model_config jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(model_config) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, generation_number)
);

CREATE TABLE sandbox_quota (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  dispatched integer NOT NULL DEFAULT 0 CHECK (dispatched >= 0)
);
INSERT INTO sandbox_quota(singleton) VALUES (true);
