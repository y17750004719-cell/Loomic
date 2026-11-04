ALTER TABLE public.agent_runs
  ADD COLUMN IF NOT EXISTS usage JSONB,
  ADD COLUMN IF NOT EXISTS performance JSONB;

COMMENT ON COLUMN public.agent_runs.usage IS
  'Provider-reported token usage aggregated for this completed agent run.';
COMMENT ON COLUMN public.agent_runs.performance IS
  'Successful model request and tool timing aggregates for this completed agent run.';

CREATE INDEX IF NOT EXISTS idx_agent_runs_session_created_at
  ON public.agent_runs(session_id, created_at DESC);
