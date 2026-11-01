ALTER TABLE public.background_jobs
  ADD COLUMN IF NOT EXISTS vendor_prediction_id TEXT,
  ADD COLUMN IF NOT EXISTS vendor_name TEXT,
  ADD COLUMN IF NOT EXISTS vendor_prediction_created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS generation_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS generation_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS vendor_output JSONB,
  ADD COLUMN IF NOT EXISTS download_completed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_background_jobs_vendor_prediction_id
  ON public.background_jobs(vendor_prediction_id)
  WHERE vendor_prediction_id IS NOT NULL;

COMMENT ON COLUMN public.background_jobs.vendor_prediction_id IS
  'Provider task ID used to resume polling without submitting another image generation request.';
COMMENT ON COLUMN public.background_jobs.vendor_output IS
  'Small provider output metadata used to resume image download and storage after a worker restart.';
COMMENT ON COLUMN public.background_jobs.generation_started_at IS
  'Set before submitting to the provider so a worker restart never submits the same job again.';
