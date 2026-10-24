-- Keep reference checks identical for scheduled and project-archive cleanup.
CREATE OR REPLACE FUNCTION public.canvas_asset_reference_documents(p_exclude_project_id uuid DEFAULT NULL)
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT d.document FROM public.canvases c
  CROSS JOIN LATERAL (VALUES (c.content::text), (c.recovered_files::text)) d(document)
  WHERE (p_exclude_project_id IS NULL OR c.project_id <> p_exclude_project_id)
    AND d.document IS NOT NULL
  UNION ALL
  -- All chats remain protected, including those in the archived project.
  SELECT d.document FROM public.chat_messages m
  CROSS JOIN LATERAL (VALUES (m.content), (m.content_blocks::text), (m.tool_activities::text)) d(document)
  WHERE d.document IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.referenced_canvas_asset_keys(p_keys text[], p_exclude_project_id uuid DEFAULT NULL)
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  -- Match escaped literal IDs/paths in one pass over each document.
  WITH pattern AS (
    SELECT string_agg(regexp_replace(key, '([\\.+*?()\[\]{}^$|])', '\\\1', 'g'), '|') AS value
    FROM unnest(p_keys) key WHERE key IS NOT NULL AND key <> ''
  )
  SELECT DISTINCT matched[1]
  FROM public.canvas_asset_reference_documents(p_exclude_project_id) document
  CROSS JOIN pattern p
  CROSS JOIN LATERAL regexp_matches(document, p.value, 'g') matched;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_orphaned_canvas_assets(
  p_grace_period interval DEFAULT interval '30 days',
  p_delete_after interval DEFAULT interval '7 days'
) RETURNS TABLE(bucket text, object_path text, asset_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH candidates AS MATERIALIZED (
    SELECT a.* FROM public.asset_objects a WHERE a.bucket = 'project-assets'
  ), referenced_keys AS MATERIALIZED (
    SELECT key FROM public.referenced_canvas_asset_keys(ARRAY(
      SELECT c.id::text FROM candidates c UNION SELECT c.object_path FROM candidates c
    )) key
  ), checked AS MATERIALIZED (
    SELECT a.*, EXISTS (
      SELECT 1 FROM referenced_keys r WHERE r.key IN (a.id::text, a.object_path)
    ) AS referenced
    FROM candidates a
  ), unmarked AS (
    UPDATE public.asset_objects a SET orphaned_at = NULL
    FROM checked c WHERE a.id = c.id AND c.orphaned_at IS NOT NULL AND c.referenced
  ), marked AS (
    UPDATE public.asset_objects a SET orphaned_at = now()
    FROM checked c WHERE a.id = c.id AND c.orphaned_at IS NULL
      AND c.object_path LIKE '%/canvas-files/%'
      AND c.created_at < now() - p_grace_period AND NOT c.referenced
  )
  SELECT a.bucket, a.object_path, a.id FROM checked a
  WHERE a.object_path LIKE '%/canvas-files/%'
    AND a.orphaned_at IS NOT NULL
    AND a.orphaned_at < now() - p_delete_after
    AND NOT a.referenced;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_project_asset_cleanup_candidates(p_project_id uuid)
RETURNS TABLE(bucket text, object_path text, asset_id uuid, referenced boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH project AS (
    SELECT id, workspace_id FROM public.projects
    WHERE id = p_project_id AND archived_at IS NOT NULL
  ), project_canvases AS (
    SELECT c.* FROM public.canvases c JOIN project p ON p.id = c.project_id
  ), canvas_files AS (
    SELECT f.value->>'dataURL' AS marker
    FROM project_canvases c
    CROSS JOIN LATERAL jsonb_each(
      CASE WHEN jsonb_typeof(c.content->'files') = 'object'
        THEN c.content->'files' ELSE '{}'::jsonb END
    ) f
    UNION
    SELECT f.value->>'dataURL'
    FROM project_canvases c
    CROSS JOIN LATERAL jsonb_each(
      CASE WHEN jsonb_typeof(c.recovered_files) = 'object'
        THEN c.recovered_files ELSE '{}'::jsonb END
    ) f
  ), candidates AS MATERIALIZED (
    SELECT a.bucket, a.object_path, a.id AS asset_id
    FROM public.asset_objects a JOIN project p ON a.workspace_id = p.workspace_id
    WHERE a.bucket = 'project-assets'
      AND (a.project_id = p.id OR EXISTS (
        SELECT 1 FROM project_canvases c
        WHERE strpos(c.content::text, a.id::text) > 0
           OR strpos(c.content::text, a.object_path) > 0
           OR strpos(c.recovered_files::text, a.id::text) > 0
           OR strpos(c.recovered_files::text, a.object_path) > 0
           OR strpos(a.object_path, '/canvas-files/' || c.id::text || '/') > 0
      ))
    UNION
    -- Canvas saves can store OSS paths without an asset_objects row.
    SELECT 'project-assets', substr(f.marker, length('oss://project-assets/') + 1), a.id
    FROM canvas_files f CROSS JOIN project p
    LEFT JOIN public.asset_objects a
      ON a.bucket = 'project-assets'
      AND a.object_path = substr(f.marker, length('oss://project-assets/') + 1)
    WHERE starts_with(f.marker, 'oss://project-assets/' || p.workspace_id::text || '/canvas-files/')
  ), referenced_keys AS MATERIALIZED (
    SELECT key FROM public.referenced_canvas_asset_keys(ARRAY(
      SELECT c.asset_id::text FROM candidates c UNION SELECT c.object_path FROM candidates c
    ), p_project_id) key
  )
  SELECT c.bucket, c.object_path, c.asset_id,
    EXISTS (SELECT 1 FROM referenced_keys r WHERE r.key IN (c.asset_id::text, c.object_path))
    OR EXISTS (SELECT 1 FROM public.asset_objects a JOIN public.projects p ON p.id = a.project_id
      WHERE a.id = c.asset_id AND p.id <> p_project_id AND p.archived_at IS NULL)
  FROM candidates c;
$$;

REVOKE ALL ON FUNCTION public.canvas_asset_reference_documents(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.referenced_canvas_asset_keys(text[], uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_project_asset_cleanup_candidates(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.canvas_asset_reference_documents(uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.referenced_canvas_asset_keys(text[], uuid)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.get_project_asset_cleanup_candidates(uuid)
  TO service_role;

COMMENT ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval) IS
  'Protects canvas, recovered-file and chat references; retains the 30-day grace and 7-day deletion delay.';
COMMENT ON FUNCTION public.get_project_asset_cleanup_candidates(uuid) IS
  'Service-only archive cleanup; excludes all canvases in the archived project but protects all chats and other canvases.';

NOTIFY pgrst, 'reload schema';
