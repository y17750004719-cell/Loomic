-- Execute with psql -v ON_ERROR_STOP=1 after 20261024000002. All fixtures roll back.
BEGIN;
DO $$
DECLARE
  workspace uuid := '00000000-0000-0000-0000-000000000002';
  project_a uuid := gen_random_uuid();
  project_b uuid := gen_random_uuid();
  canvas_a uuid := gen_random_uuid();
  canvas_a2 uuid := gen_random_uuid();
  canvas_b uuid := gen_random_uuid();
  session uuid := gen_random_uuid();
  own uuid := gen_random_uuid();
  shared uuid := gen_random_uuid();
  chat_text uuid := gen_random_uuid();
  chat_blocks uuid := gen_random_uuid();
  chat_tools uuid := gen_random_uuid();
  recovered uuid := gen_random_uuid();
  orphan uuid := gen_random_uuid();
  old_unmarked uuid := gen_random_uuid();
  recent uuid := gen_random_uuid();
  owned_upload uuid := gen_random_uuid();
  foreign_upload uuid := gen_random_uuid();
  active_owned uuid := gen_random_uuid();
  active_path uuid := gen_random_uuid();
  active_unmarked uuid := gen_random_uuid();
  prefix text := workspace::text || '/canvas-files/' || canvas_a::text || '/';
  candidate record;
BEGIN
  INSERT INTO public.projects(id, workspace_id, name, slug)
    VALUES (project_a, workspace, 'Asset cleanup test A', project_a::text),
           (project_b, workspace, 'Asset cleanup test B', project_b::text);
  INSERT INTO public.canvases(id, project_id, name, content)
    VALUES (canvas_a, project_a, 'A', jsonb_build_object(
      'elements', jsonb_build_array(own, shared, chat_text, chat_blocks, chat_tools, recovered, foreign_upload),
      'files', jsonb_build_object(
        'own', jsonb_build_object('dataURL', 'oss://project-assets/' || prefix || own::text || '.png'),
        'unregistered', jsonb_build_object('dataURL', 'oss://project-assets/' || prefix || 'unregistered.png')))),
      (canvas_a2, project_a, 'A2', jsonb_build_object('elements', jsonb_build_array(own))),
      (canvas_b, project_b, 'B', jsonb_build_object('elements', jsonb_build_array(shared)));
  UPDATE public.canvases SET recovered_files = jsonb_build_object(
    'recovered', jsonb_build_object('dataURL', 'oss://project-assets/' || prefix || recovered::text || '.png'))
    WHERE id = canvas_b;
  INSERT INTO public.asset_objects(id, workspace_id, bucket, object_path, created_at, orphaned_at)
    SELECT id, workspace, 'project-assets', prefix || id::text || '.png',
      now() - interval '50 days', now() - interval '8 days'
    FROM unnest(ARRAY[own, shared, chat_text, chat_blocks, chat_tools, recovered, orphan]) id;
  INSERT INTO public.asset_objects(id, workspace_id, bucket, object_path, created_at)
    VALUES (old_unmarked, workspace, 'project-assets', prefix || old_unmarked::text || '.png', now() - interval '35 days'),
           (recent, workspace, 'project-assets', prefix || recent::text || '.png', now());
  INSERT INTO public.asset_objects(id, workspace_id, project_id, bucket, object_path)
    VALUES (owned_upload, workspace, project_a, 'project-assets', workspace::text || '/uploads/' || owned_upload::text || '.png'),
           (foreign_upload, workspace, project_b, 'project-assets', workspace::text || '/uploads/' || foreign_upload::text || '.png');
  INSERT INTO public.asset_objects(id, workspace_id, project_id, bucket, object_path, created_at, orphaned_at)
    VALUES (active_owned, workspace, project_b, 'project-assets', prefix || active_owned::text || '.png', now() - interval '500 days', now() - interval '400 days'),
           (active_path, workspace, NULL, 'project-assets', workspace::text || '/canvas-files/' || canvas_b::text || '/' || active_path::text || '.png', now() - interval '500 days', now() - interval '400 days'),
           (active_unmarked, workspace, project_b, 'project-assets', prefix || active_unmarked::text || '.png', now() - interval '500 days', NULL);
  INSERT INTO public.chat_sessions(id, canvas_id, title) VALUES (session, canvas_a, 'Cleanup test');
  INSERT INTO public.chat_messages(session_id, role, content, content_blocks, tool_activities)
    VALUES (session, 'user', 'Use asset ' || chat_text::text, NULL, NULL),
           (session, 'assistant', '', jsonb_build_array(jsonb_build_object('imageUrl', prefix || chat_blocks::text || '.png')), NULL),
           (session, 'assistant', '', NULL, jsonb_build_array(jsonb_build_object('assetId', chat_tools)));

  ASSERT NOT EXISTS (SELECT 1 FROM public.get_project_asset_cleanup_candidates(project_a)),
    'Active project must never be cleaned';
  UPDATE public.projects SET archived_at = now() WHERE id = project_a;
  ASSERT (SELECT count(*) = count(DISTINCT object_path) FROM public.get_project_asset_cleanup_candidates(project_a)),
    'Candidates must be deduplicated';
  ASSERT EXISTS (SELECT 1 FROM public.get_project_asset_cleanup_candidates(project_a)
    WHERE asset_id = own AND NOT referenced), 'Same-project canvases must not block archive cleanup';
  ASSERT EXISTS (SELECT 1 FROM public.get_project_asset_cleanup_candidates(project_a)
    WHERE asset_id = owned_upload AND NOT referenced), 'Include owned uploads without canvas references';
  ASSERT EXISTS (SELECT 1 FROM public.get_project_asset_cleanup_candidates(project_a)
    WHERE asset_id = foreign_upload AND referenced), 'Preserve assets owned by another active project';
  ASSERT EXISTS (SELECT 1 FROM public.get_project_asset_cleanup_candidates(project_a)
    WHERE asset_id IS NULL AND object_path = prefix || 'unregistered.png' AND NOT referenced),
    'Include OSS files with no metadata row';
  FOR candidate IN SELECT * FROM public.get_project_asset_cleanup_candidates(project_a)
    WHERE asset_id = ANY(ARRAY[shared, chat_text, chat_blocks, chat_tools, recovered]) LOOP
    ASSERT candidate.referenced, 'Shared or chat asset must be preserved: ' || candidate.asset_id;
  END LOOP;
  ASSERT (SELECT count(*) = 5 FROM public.get_project_asset_cleanup_candidates(project_a)
    WHERE asset_id = ANY(ARRAY[shared, chat_text, chat_blocks, chat_tools, recovered])), 'Missing referenced candidate';

  ASSERT EXISTS (SELECT 1 FROM public.cleanup_orphaned_canvas_assets() WHERE asset_id = orphan),
    'Expired orphan must remain eligible for manual maintenance';
  ASSERT NOT EXISTS (SELECT 1 FROM public.asset_objects
    WHERE id = ANY(ARRAY[active_owned, active_path, active_unmarked]) AND orphaned_at IS NOT NULL),
    'Retained projects must keep all owned/path-associated assets even without references and after 500 days';
  ASSERT NOT EXISTS (SELECT 1 FROM public.cleanup_orphaned_canvas_assets()
    WHERE asset_id = ANY(ARRAY[active_owned, active_path, active_unmarked])),
    'Manual maintenance must never return retained-project assets';
  ASSERT NOT EXISTS (SELECT 1 FROM public.asset_objects
    WHERE id = ANY(ARRAY[own, shared, chat_text, chat_blocks, chat_tools, recovered]) AND orphaned_at IS NOT NULL),
    'Manual cleanup must unmark all canvas, recovery and chat references';
  ASSERT (SELECT orphaned_at IS NOT NULL FROM public.asset_objects WHERE id = old_unmarked),
    'Old unreferenced assets must be marked';
  ASSERT (SELECT orphaned_at IS NULL FROM public.asset_objects WHERE id = recent),
    'Recent assets must keep their grace period';
  ASSERT NOT EXISTS (SELECT 1 FROM public.cleanup_orphaned_canvas_assets() WHERE asset_id IN (old_unmarked, recent)),
    'New orphan markings must retain the seven-day delay';
  ASSERT NOT has_function_privilege('anon', 'public.get_project_asset_cleanup_candidates(uuid)', 'EXECUTE'),
    'Cleanup candidates must not be exposed to browsers';
  ASSERT NOT has_function_privilege('authenticated', 'public.canvas_asset_reference_documents(uuid)', 'EXECUTE'),
    'Reference inspection must remain service-only';
  ASSERT has_function_privilege('service_role', 'public.get_project_asset_cleanup_candidates(uuid)', 'EXECUTE'),
    'Server must be able to query cleanup candidates';
  ASSERT NOT has_function_privilege('authenticated', 'public.cleanup_orphaned_canvas_assets(interval, interval)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.cleanup_orphaned_canvas_assets(interval, interval)', 'EXECUTE'),
    'Manual maintenance must remain service-only';
  INSERT INTO public.chat_messages(session_id, role, content)
    VALUES (session, 'user', 'literal/path_[1]+(a).png and literal/pathX1a.png');
  ASSERT (SELECT array_agg(key) = ARRAY['literal/path_[1]+(a).png']
    FROM public.referenced_canvas_asset_keys(ARRAY['literal/path_[1]+(a).png', 'literal/path_1a.png']) key),
    'Reference paths must be matched literally, including regex and LIKE metacharacters';
END $$;
ROLLBACK;
