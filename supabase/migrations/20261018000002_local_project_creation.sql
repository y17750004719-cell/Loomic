create or replace function public.create_project_with_canvas_local(
  p_workspace_id uuid,
  p_user_id uuid,
  p_name text,
  p_slug text,
  p_description text default null,
  p_canvas_name text default 'Main Canvas'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_canvas_id uuid;
  v_project record;
  v_canvas record;
begin
  if not exists (
    select 1
    from public.workspaces
    where id = p_workspace_id
      and owner_user_id = p_user_id
      and type = 'personal'
  ) then
    raise exception 'User is not the owner of this personal workspace'
      using errcode = '42501';
  end if;

  insert into public.projects (workspace_id, name, slug, description, created_by)
  values (p_workspace_id, p_name, p_slug, p_description, p_user_id)
  returning id into v_project_id;

  insert into public.canvases (project_id, name, is_primary, created_by)
  values (v_project_id, p_canvas_name, true, p_user_id)
  returning id into v_canvas_id;

  select id, name, slug, description, created_at, updated_at, workspace_id
  into v_project
  from public.projects
  where id = v_project_id;

  select id, name, is_primary
  into v_canvas
  from public.canvases
  where id = v_canvas_id;

  return jsonb_build_object(
    'project', jsonb_build_object(
      'id', v_project.id,
      'name', v_project.name,
      'slug', v_project.slug,
      'description', v_project.description,
      'created_at', v_project.created_at,
      'updated_at', v_project.updated_at,
      'workspace_id', v_project.workspace_id
    ),
    'canvas', jsonb_build_object(
      'id', v_canvas.id,
      'name', v_canvas.name,
      'is_primary', v_canvas.is_primary
    )
  );
end;
$$;

revoke all on function public.create_project_with_canvas_local(
  uuid, uuid, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.create_project_with_canvas_local(
  uuid, uuid, text, text, text, text
) to service_role;
