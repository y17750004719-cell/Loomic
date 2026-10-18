-- Code-quality hardening: webhook deduplication, atomic credit grants, and job enqueueing.

ALTER TABLE public.canvases
  ADD COLUMN IF NOT EXISTS files_recovered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recovered_files jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_bg_jobs_canvas_recovery
  ON public.background_jobs(canvas_id, job_type, status, created_at DESC)
  WHERE canvas_id IS NOT NULL;

ALTER TABLE public.payment_events
  ADD COLUMN IF NOT EXISTS event_hash text,
  ADD COLUMN IF NOT EXISTS processing_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_events_event_hash
  ON public.payment_events(event_hash)
  WHERE event_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION public.claim_payment_event(p_event_hash text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_processed boolean;
BEGIN
  UPDATE public.payment_events
  SET processing_at = now()
  WHERE event_hash = p_event_hash
    AND processed = false
    AND (processing_at IS NULL OR processing_at < now() - interval '5 minutes');

  IF FOUND THEN
    RETURN 'claimed';
  END IF;

  SELECT processed INTO v_processed
  FROM public.payment_events
  WHERE event_hash = p_event_hash;

  IF v_processed IS TRUE THEN
    RETURN 'processed';
  END IF;
  RETURN 'busy';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_payment_event(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_payment_event(text) TO service_role;

ALTER TABLE public.credit_transactions
  ADD COLUMN IF NOT EXISTS idempotency_key text;

ALTER TABLE public.asset_objects
  ADD COLUMN IF NOT EXISTS orphaned_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_transactions_idempotency
  ON public.credit_transactions(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.grant_subscription_credits(
  p_workspace_id uuid,
  p_plan public.subscription_plan,
  p_credits integer,
  p_idempotency_key text
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_balance integer;
  v_version integer;
  v_new_balance integer;
BEGIN
  IF p_credits <= 0 OR NULLIF(btrim(p_idempotency_key), '') IS NULL THEN
    RAISE EXCEPTION 'INVALID_GRANT: credits and idempotency key are required';
  END IF;

  SELECT balance, version INTO v_balance, v_version
  FROM public.credit_balances
  WHERE workspace_id = p_workspace_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.credit_balances (workspace_id, balance, version)
    VALUES (p_workspace_id, 0, 0)
    ON CONFLICT (workspace_id) DO NOTHING;
    SELECT balance, version INTO v_balance, v_version
    FROM public.credit_balances
    WHERE workspace_id = p_workspace_id
    FOR UPDATE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.credit_transactions
    WHERE idempotency_key = p_idempotency_key
  ) THEN
    RETURN COALESCE(v_balance, 0);
  END IF;

  v_new_balance := COALESCE(v_balance, 0) + p_credits;
  UPDATE public.credit_balances
  SET balance = v_new_balance, version = COALESCE(v_version, 0) + 1, updated_at = now()
  WHERE workspace_id = p_workspace_id;

  INSERT INTO public.credit_transactions
    (workspace_id, transaction_type, amount, balance_after, description, idempotency_key)
  VALUES
    (p_workspace_id, 'subscription_grant', p_credits, v_new_balance,
     p_plan::text || ' plan - monthly credits granted', p_idempotency_key);

  RETURN v_new_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.grant_subscription_credits(
  uuid, public.subscription_plan, integer, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_subscription_credits(
  uuid, public.subscription_plan, integer, text
) TO service_role;

CREATE OR REPLACE FUNCTION public.create_job_and_enqueue(
  p_workspace_id uuid,
  p_project_id uuid,
  p_canvas_id uuid,
  p_session_id uuid,
  p_thread_id text,
  p_queue_name text,
  p_job_type public.background_job_type,
  p_payload jsonb,
  p_created_by uuid
) RETURNS SETOF public.background_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.background_jobs;
  v_expected_queue text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
    AND auth.uid() IS DISTINCT FROM p_created_by THEN
    RAISE EXCEPTION 'FORBIDDEN: created_by must match authenticated user';
  END IF;

  v_expected_queue := CASE p_job_type
    WHEN 'image_generation' THEN 'image_generation_jobs'
    WHEN 'video_generation' THEN 'video_generation_jobs'
    ELSE NULL
  END;
  IF v_expected_queue IS NULL OR p_queue_name IS DISTINCT FROM v_expected_queue THEN
    RAISE EXCEPTION 'INVALID_QUEUE: queue does not match job type';
  END IF;

  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.workspace_members
      WHERE workspace_id = p_workspace_id AND user_id = p_created_by
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: user is not a workspace member';
    END IF;

    IF p_project_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.projects
      WHERE id = p_project_id AND workspace_id = p_workspace_id
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: project does not belong to workspace';
    END IF;

    IF p_canvas_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.canvases c
      JOIN public.projects p ON p.id = c.project_id
      WHERE c.id = p_canvas_id
        AND p.workspace_id = p_workspace_id
        AND (p_project_id IS NULL OR c.project_id = p_project_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: canvas does not belong to workspace';
    END IF;

    IF p_session_id IS NOT NULL AND NOT EXISTS (
      SELECT 1
      FROM public.chat_sessions s
      JOIN public.canvases c ON c.id = s.canvas_id
      JOIN public.projects p ON p.id = c.project_id
      WHERE s.id = p_session_id
        AND p.workspace_id = p_workspace_id
        AND (p_canvas_id IS NULL OR s.canvas_id = p_canvas_id)
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: session does not belong to workspace';
    END IF;
  END IF;

  INSERT INTO public.background_jobs (
    workspace_id, project_id, canvas_id, session_id, thread_id,
    queue_name, job_type, payload, created_by
  ) VALUES (
    p_workspace_id, p_project_id, p_canvas_id, p_session_id, p_thread_id,
    p_queue_name, p_job_type, COALESCE(p_payload, '{}'::jsonb), p_created_by
  ) RETURNING * INTO v_job;

  PERFORM pgmq.send(
    p_queue_name,
    jsonb_build_object(
      'job_id', v_job.id,
      'job_type', p_job_type,
      'workspace_id', p_workspace_id,
      'canvas_id', p_canvas_id,
      'session_id', p_session_id
    ),
    0
  );

  RETURN NEXT v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.create_job_and_enqueue(
  uuid, uuid, uuid, uuid, text, text, public.background_job_type, jsonb, uuid
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_job_and_enqueue(
  uuid, uuid, uuid, uuid, text, text, public.background_job_type, jsonb, uuid
) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_brand_kit_atomic(
  p_user_id uuid,
  p_kit_id uuid,
  p_name text DEFAULT NULL,
  p_guidance_text text DEFAULT NULL,
  p_update_guidance_text boolean DEFAULT false,
  p_is_default boolean DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS DISTINCT FROM p_user_id AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'FORBIDDEN: user mismatch';
  END IF;

  PERFORM 1 FROM public.brand_kits
  WHERE id = p_kit_id AND user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: brand kit not found';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));
  IF p_is_default IS TRUE THEN
    UPDATE public.brand_kits SET is_default = false
    WHERE user_id = p_user_id AND is_default = true AND id <> p_kit_id;
  END IF;

  UPDATE public.brand_kits
  SET name = COALESCE(p_name, name),
      guidance_text = CASE WHEN p_update_guidance_text THEN p_guidance_text ELSE guidance_text END,
      is_default = COALESCE(p_is_default, is_default),
      updated_at = now()
  WHERE id = p_kit_id AND user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_brand_kit_atomic(
  uuid, uuid, text, text, boolean, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_brand_kit_atomic(
  uuid, uuid, text, text, boolean, boolean
) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.cleanup_orphaned_canvas_assets(
  p_grace_period interval DEFAULT interval '30 days',
  p_delete_after interval DEFAULT interval '7 days'
) RETURNS TABLE(bucket text, object_path text, asset_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.asset_objects a
  SET orphaned_at = NULL
  WHERE a.bucket = 'project-assets'
    AND a.orphaned_at IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.canvases c
      WHERE c.content::text LIKE '%' || a.id::text || '%'
         OR c.content::text LIKE '%' || a.object_path || '%'
    );

  UPDATE public.asset_objects a
  SET orphaned_at = now()
  WHERE a.bucket = 'project-assets'
    AND a.object_path LIKE '%/canvas-files/%'
    AND a.orphaned_at IS NULL
    AND a.created_at < now() - p_grace_period
    AND NOT EXISTS (
      SELECT 1
      FROM public.canvases c
      WHERE c.content::text LIKE '%' || a.id::text || '%'
         OR c.content::text LIKE '%' || a.object_path || '%'
    );

  RETURN QUERY
  SELECT a.bucket, a.object_path, a.id
  FROM public.asset_objects a
  WHERE a.bucket = 'project-assets'
    AND a.orphaned_at IS NOT NULL
    AND a.orphaned_at < now() - p_delete_after
    AND NOT EXISTS (
      SELECT 1
      FROM public.canvases c
      WHERE c.content::text LIKE '%' || a.id::text || '%'
         OR c.content::text LIKE '%' || a.object_path || '%'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval)
  TO service_role;
