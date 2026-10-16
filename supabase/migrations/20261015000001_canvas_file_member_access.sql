-- Canvas edits and their image files use the same project membership boundary.
-- Existing workspace-root asset policies remain in place for other assets.
create or replace function private.is_canvas_file_member(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.canvases c
    join public.projects p on p.id = c.project_id
    where private.is_project_member(c.project_id)
      and (
        (
          (storage.foldername(p_name))[1] = 'canvas-files'
          and c.id = private.try_parse_uuid((storage.foldername(p_name))[2])
        )
        or (
          (storage.foldername(p_name))[2] = 'canvas-files'
          and p.workspace_id = private.try_parse_uuid((storage.foldername(p_name))[1])
          and c.id = private.try_parse_uuid((storage.foldername(p_name))[3])
        )
      )
  );
$$;

revoke all on function private.is_canvas_file_member(text) from public, anon, authenticated;
grant execute on function private.is_canvas_file_member(text) to authenticated;

drop policy if exists "canvas_files_select_member" on storage.objects;
create policy "canvas_files_select_member"
on storage.objects for select to authenticated
using (bucket_id = 'project-assets' and private.is_canvas_file_member(name));

drop policy if exists "canvas_files_insert_member" on storage.objects;
create policy "canvas_files_insert_member"
on storage.objects for insert to authenticated
with check (bucket_id = 'project-assets' and private.is_canvas_file_member(name));

drop policy if exists "canvas_files_update_member" on storage.objects;
create policy "canvas_files_update_member"
on storage.objects for update to authenticated
using (bucket_id = 'project-assets' and private.is_canvas_file_member(name))
with check (bucket_id = 'project-assets' and private.is_canvas_file_member(name));

drop policy if exists "canvases_update_admin" on public.canvases;
drop policy if exists "canvases_update_member" on public.canvases;
create policy "canvases_update_member"
on public.canvases for update to authenticated
using ((select private.is_project_member(project_id)))
with check ((select private.is_project_member(project_id)));
