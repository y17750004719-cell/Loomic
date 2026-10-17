-- Revert project-assets bucket to public for thumbnail access.
-- Project thumbnails need to be accessible via public URLs for reliable display.
-- RLS policies still control who can upload/modify assets.
update storage.buckets
set public = true
where id = 'project-assets';
