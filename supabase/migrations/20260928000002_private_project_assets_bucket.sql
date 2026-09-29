-- Generated project assets are private and are exposed through short-lived
-- signed URLs issued after the authenticated asset check.
update storage.buckets
set public = false
where id = 'project-assets';

-- Keep authenticated workspace members able to download their own project
-- assets. This policy is idempotent because earlier migrations used this name.
drop policy if exists "project_assets_select_member" on storage.objects;
create policy "project_assets_select_member"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'project-assets'
  and (
    select private.is_workspace_member(
      private.try_parse_uuid((storage.foldername(name))[1])
    )
  )
);
