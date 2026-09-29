-- Keep legacy canvas-files/<canvasId>/... objects readable after the
-- project-assets bucket becomes private. New generated assets use a workspace
-- UUID as their first path segment; older canvas files use the canvas UUID.
create or replace function private.is_canvas_workspace_member(p_canvas_id uuid)
returns boolean
language sql
security definer
set search_path = public, private
stable
as $$
  select exists (
    select 1
    from public.canvases c
    join public.projects p on p.id = c.project_id
    where c.id = p_canvas_id
      and private.is_workspace_member(p.workspace_id)
  );
$$;

revoke all on function private.is_canvas_workspace_member(uuid) from public, anon, authenticated;
grant execute on function private.is_canvas_workspace_member(uuid) to authenticated;

drop policy if exists "project_assets_select_member" on storage.objects;
create policy "project_assets_select_member"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'project-assets'
  and (
    private.is_workspace_member(
      private.try_parse_uuid((storage.foldername(name))[1])
    )
    or (
      (storage.foldername(name))[1] = 'canvas-files'
      and private.is_canvas_workspace_member(
        private.try_parse_uuid((storage.foldername(name))[2])
      )
    )
  )
);
