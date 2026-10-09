-- Remove the retired screenshot storage paths and policies.
--
-- The old canvas screenshot migration created a public `canvases` bucket. The
-- current screenshot tool persisted through the generic upload service instead,
-- so those files live in `project-assets` with a `gen-canvas-screenshot-`
-- filename marker. Clean both locations while preserving normal canvas data and
-- other project assets.

-- Supabase protects storage tables from direct deletes by default. Migrations
-- run in a transaction, so enable the same guarded delete path used by the
-- storage service for this explicit cleanup only.
set local storage.allow_delete_query = 'true';

-- Legacy screenshot bucket.
delete from storage.objects
where bucket_id = 'canvases';

drop policy if exists "canvases_insert_authenticated" on storage.objects;
drop policy if exists "canvases_select_public" on storage.objects;

delete from storage.buckets
where id = 'canvases';

-- Screenshot files uploaded through persistImage. Delete storage rows first so
-- orphaned files are removed even if their asset metadata row is missing.
delete from storage.objects
where bucket_id = 'project-assets'
  and position('gen-canvas-screenshot-' in name) > 0;

-- Remove the matching application-level asset metadata.
delete from public.asset_objects
where bucket = 'project-assets'
  and position('gen-canvas-screenshot-' in object_path) > 0;
