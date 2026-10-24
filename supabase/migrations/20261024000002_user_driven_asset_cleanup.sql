-- Manual maintenance must preserve all assets belonging to retained projects.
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
    SELECT a.*, (
      EXISTS (SELECT 1 FROM referenced_keys r WHERE r.key IN (a.id::text, a.object_path))
      OR EXISTS (SELECT 1 FROM public.projects p
        WHERE p.id = a.project_id AND p.archived_at IS NULL)
      OR EXISTS (SELECT 1 FROM public.canvases c JOIN public.projects p ON p.id = c.project_id
        WHERE p.archived_at IS NULL AND p.workspace_id = a.workspace_id
          AND starts_with(a.object_path, a.workspace_id::text || '/canvas-files/' || c.id::text || '/'))
    ) AS protected
    FROM candidates a
  ), unmarked AS (
    UPDATE public.asset_objects a SET orphaned_at = NULL
    FROM checked c WHERE a.id = c.id AND c.orphaned_at IS NOT NULL AND c.protected
  ), marked AS (
    UPDATE public.asset_objects a SET orphaned_at = now()
    FROM checked c WHERE a.id = c.id AND c.orphaned_at IS NULL
      AND c.object_path LIKE '%/canvas-files/%'
      AND c.created_at < now() - p_grace_period AND NOT c.protected
  )
  SELECT a.bucket, a.object_path, a.id FROM checked a
  WHERE a.object_path LIKE '%/canvas-files/%'
    AND a.orphaned_at IS NOT NULL
    AND a.orphaned_at < now() - p_delete_after
    AND NOT a.protected;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval)
  TO service_role;

COMMENT ON FUNCTION public.cleanup_orphaned_canvas_assets(interval, interval) IS
  'Manual service-only maintenance; preserves retained projects, canvas/recovered-file/chat references and the 30-day grace plus 7-day delay. No Worker scheduler.';

NOTIFY pgrst, 'reload schema';
