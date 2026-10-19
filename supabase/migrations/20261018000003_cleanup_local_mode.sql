-- Local-only migration. Back up the database and migrate Storage before applying.
-- IDs are UUIDs because the existing project/canvas schema uses UUID foreign keys.
BEGIN;
SET LOCAL search_path = public, pg_catalog;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP TRIGGER IF EXISTS trg_init_workspace_credits ON public.workspaces;
DROP TRIGGER IF EXISTS profiles_prevent_email_change ON public.profiles;

DO $$
DECLARE fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE (n.nspname = 'public' AND p.proname = ANY(ARRAY[
      'bootstrap_viewer', 'handle_new_user', 'init_workspace_credits',
      'claim_daily_credits', 'deduct_credits', 'refund_credits',
      'grant_plan_credits', 'grant_subscription_credits', 'update_brand_kit_atomic',
      'claim_payment_event',
      'create_project_with_canvas'
    ])) OR (n.nspname = 'private' AND p.proname = ANY(ARRAY[
      'bootstrap_user_foundation', 'is_workspace_member', 'is_workspace_owner',
      'is_workspace_admin_or_owner', 'is_project_member', 'is_project_admin_or_owner',
      'prevent_profile_email_change'
    ]))
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', fn.signature);
  END LOOP;
END $$;

ALTER TABLE public.projects DROP COLUMN IF EXISTS brand_kit_id;
ALTER TABLE public.background_jobs DROP COLUMN IF EXISTS credits_transaction_id;
ALTER TABLE public.background_jobs DROP COLUMN IF EXISTS credits_cost;
DROP TABLE IF EXISTS public.payment_events, public.subscriptions,
  public.credit_transactions, public.daily_credit_claims, public.credit_balances,
  public.workspace_members, public.brand_kit_assets, public.brand_kits,
  public.home_example_examples, public.home_example_categories,
  public.home_discovery_cases, public.home_discovery_categories CASCADE;
DROP TYPE IF EXISTS public.billing_period, public.subscription_plan,
  public.credit_transaction_type, public.brand_kit_asset_type CASCADE;

-- Application ownership no longer depends on Supabase Auth identities.
DO $$
DECLARE fk record;
BEGIN
  FOR fk IN
    SELECT conrelid::regclass AS child, conname, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE contype = 'f' AND confrelid = 'auth.users'::regclass
      AND connamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.child, fk.conname);
    IF fk.child <> 'public.profiles'::regclass THEN
      EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.child, fk.conname,
        replace(fk.definition, 'auth.users', 'public.profiles'));
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.bootstrap_local_viewer()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  local_user constant uuid := '00000000-0000-0000-0000-000000000001';
  local_workspace constant uuid := '00000000-0000-0000-0000-000000000002';
  profile public.profiles;
  workspace public.workspaces;
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (local_user, 'local@loomic.app', 'Local User')
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.workspaces (id, name, type, owner_user_id)
  VALUES (local_workspace, 'My Workspace', 'personal', local_user)
  ON CONFLICT (id) DO NOTHING;
  SELECT * INTO STRICT profile FROM public.profiles WHERE id = local_user;
  SELECT * INTO STRICT workspace FROM public.workspaces WHERE id = local_workspace;
  RETURN jsonb_build_object(
    'profile', jsonb_build_object('id', profile.id, 'email', profile.email,
      'displayName', profile.display_name, 'avatarUrl', profile.avatar_url),
    'workspace', jsonb_build_object('id', workspace.id, 'name', workspace.name,
      'type', workspace.type, 'ownerUserId', workspace.owner_user_id),
    'membership', jsonb_build_object('userId', local_user,
      'workspaceId', local_workspace, 'role', 'owner')
  );
END $$;
REVOKE ALL ON FUNCTION public.bootstrap_local_viewer() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_local_viewer() TO service_role;

SELECT public.bootstrap_local_viewer();

-- Prefer the previous local workspace's settings when several workspaces merge.
INSERT INTO public.workspace_settings (workspace_id, default_model)
SELECT '00000000-0000-0000-0000-000000000002', s.default_model
FROM public.workspace_settings s JOIN public.workspaces w ON w.id = s.workspace_id
JOIN public.profiles p ON p.id = w.owner_user_id
WHERE s.workspace_id <> '00000000-0000-0000-0000-000000000002'
ORDER BY (p.email IN ('local@loomic.local', 'local@loomic.app')) DESC, s.updated_at DESC
LIMIT 1 ON CONFLICT (workspace_id) DO NOTHING;

INSERT INTO public.workspace_skills (workspace_id, skill_id, enabled, config, installed_by)
SELECT '00000000-0000-0000-0000-000000000002', skill_id, enabled, config,
  '00000000-0000-0000-0000-000000000001'
FROM (
  SELECT DISTINCT ON (s.skill_id) s.skill_id, s.enabled, s.config
  FROM public.workspace_skills s JOIN public.workspaces w ON w.id = s.workspace_id
  JOIN public.profiles p ON p.id = w.owner_user_id
  WHERE s.workspace_id <> '00000000-0000-0000-0000-000000000002'
  ORDER BY s.skill_id, (p.email IN ('local@loomic.local', 'local@loomic.app')) DESC,
    s.installed_at DESC, s.id
) chosen
ON CONFLICT (workspace_id, skill_id) DO UPDATE
SET enabled = excluded.enabled, config = excluded.config, installed_by = excluded.installed_by;

-- Resolve duplicate slugs before merging; preserve IDs, names, contents and URLs.
DO $$
DECLARE project record; candidate text;
BEGIN
  FOR project IN
    SELECT id, slug FROM (
      SELECT id, slug, row_number() OVER (
        PARTITION BY slug ORDER BY (workspace_id = '00000000-0000-0000-0000-000000000002') DESC,
          created_at, id
      ) AS position FROM public.projects
    ) ranked WHERE position > 1
  LOOP
    candidate := project.slug || '-' || project.id;
    WHILE EXISTS (SELECT 1 FROM public.projects WHERE slug = candidate) LOOP
      candidate := candidate || '-local';
    END LOOP;
    UPDATE public.projects SET slug = candidate WHERE id = project.id;
  END LOOP;
END $$;

ALTER TABLE public.asset_objects ALTER CONSTRAINT asset_objects_project_workspace_fkey
  DEFERRABLE INITIALLY IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
UPDATE public.projects SET workspace_id = '00000000-0000-0000-0000-000000000002';
UPDATE public.asset_objects SET workspace_id = '00000000-0000-0000-0000-000000000002';
UPDATE public.assets SET workspace_id = '00000000-0000-0000-0000-000000000002';
UPDATE public.background_jobs SET workspace_id = '00000000-0000-0000-0000-000000000002';

DO $$
DECLARE column_ref record;
BEGIN
  FOR column_ref IN
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name IN ('created_by', 'installed_by')
  LOOP
    EXECUTE format('UPDATE public.%I SET %I = %L WHERE %I IS NOT NULL',
      column_ref.table_name, column_ref.column_name,
      '00000000-0000-0000-0000-000000000001', column_ref.column_name);
  END LOOP;
END $$;

DELETE FROM public.workspaces WHERE id <> '00000000-0000-0000-0000-000000000002';
DELETE FROM public.profiles WHERE id <> '00000000-0000-0000-0000-000000000001';
SET CONSTRAINTS ALL IMMEDIATE;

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
SET search_path = ''
AS $$
DECLARE
  v_job public.background_jobs;
  v_expected_queue text;
BEGIN
  IF p_created_by IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid
    OR p_workspace_id IS DISTINCT FROM '00000000-0000-0000-0000-000000000002'::uuid THEN
    RAISE EXCEPTION 'FORBIDDEN: expected the local user and workspace';
  END IF;

  v_expected_queue := CASE p_job_type
    WHEN 'image_generation' THEN 'image_generation_jobs'
    WHEN 'video_generation' THEN 'video_generation_jobs'
    ELSE NULL
  END;
  IF v_expected_queue IS NULL OR p_queue_name IS DISTINCT FROM v_expected_queue THEN
    RAISE EXCEPTION 'INVALID_QUEUE: queue does not match job type';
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

-- Browsers use the loopback API; keep direct database access closed after auth removal.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
