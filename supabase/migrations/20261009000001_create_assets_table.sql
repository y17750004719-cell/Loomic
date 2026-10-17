-- Create assets table for tracking image generation and edit history
-- This enables continuous image editing with version chain management

create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  parent_asset_id uuid references public.assets(id) on delete set null,
  version int not null default 1,
  url text not null,
  mime_type text,
  width int,
  height int,
  title text,
  prompt text,
  model text,
  canvas_element_id text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Add index for parent_asset_id to efficiently query version chains
create index if not exists assets_parent_asset_id_idx on public.assets(parent_asset_id);

-- Add index for workspace_id for efficient workspace queries
create index if not exists assets_workspace_id_idx on public.assets(workspace_id);

-- Add index for project_id for efficient project queries
create index if not exists assets_project_id_idx on public.assets(project_id);

-- Add index for canvas_element_id for efficient canvas element lookups
create index if not exists assets_canvas_element_id_idx on public.assets(canvas_element_id);

-- Enable RLS
alter table public.assets enable row level security;

-- RLS policies: workspace members can read all assets in their workspace
create policy "assets_select_workspace_member"
on public.assets
for select
to authenticated
using (
  exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = assets.workspace_id
      and wm.user_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.workspaces w
    where w.id = assets.workspace_id
      and w.owner_user_id = (select auth.uid())
  )
);

-- RLS policies: workspace admins/owners can insert assets
create policy "assets_insert_admin"
on public.assets
for insert
to authenticated
with check (
  (select private.is_workspace_admin_or_owner(workspace_id))
  and (created_by is null or created_by = (select auth.uid()))
);

-- RLS policies: workspace admins/owners can update assets
create policy "assets_update_admin"
on public.assets
for update
to authenticated
using ((select private.is_workspace_admin_or_owner(workspace_id)))
with check ((select private.is_workspace_admin_or_owner(workspace_id)));

-- RLS policies: workspace admins/owners can delete assets
create policy "assets_delete_admin"
on public.assets
for delete
to authenticated
using ((select private.is_workspace_admin_or_owner(workspace_id)));

-- Add trigger to update updated_at timestamp
create or replace function private.update_assets_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create trigger assets_update_updated_at
before update on public.assets
for each row
execute function private.update_assets_updated_at();
