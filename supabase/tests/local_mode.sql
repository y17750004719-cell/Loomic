-- Run against a local database after 20261018000003; makes no lasting changes.
BEGIN;
DO $$
DECLARE table_name text;
BEGIN
  ASSERT (SELECT count(*) = 1 FROM public.profiles), 'Expected one local profile';
  ASSERT (SELECT count(*) = 1 FROM public.workspaces), 'Expected one local workspace';
  ASSERT EXISTS (SELECT 1 FROM public.profiles
    WHERE id = '00000000-0000-0000-0000-000000000001'), 'Wrong local user ID';
  ASSERT EXISTS (SELECT 1 FROM public.workspaces
    WHERE id = '00000000-0000-0000-0000-000000000002'
      AND owner_user_id = '00000000-0000-0000-0000-000000000001'), 'Wrong local workspace';
  ASSERT NOT EXISTS (SELECT 1 FROM public.projects
    WHERE workspace_id <> '00000000-0000-0000-0000-000000000002'), 'Unmerged project';
  ASSERT NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace AND confrelid = 'auth.users'::regclass),
    'Application still depends on Auth identities';
  FOREACH table_name IN ARRAY ARRAY['workspace_members', 'subscriptions', 'payment_events',
    'credit_balances', 'credit_transactions', 'daily_credit_claims', 'brand_kits',
    'brand_kit_assets', 'home_example_categories', 'home_example_examples',
    'home_discovery_categories', 'home_discovery_cases'] LOOP
    ASSERT to_regclass('public.' || table_name) IS NULL, 'Retired table remains: ' || table_name;
  END LOOP;
  ASSERT NOT has_function_privilege('anon', 'public.bootstrap_local_viewer()', 'EXECUTE'),
    'Anonymous browser can bootstrap database';
  ASSERT NOT has_table_privilege('authenticated', 'public.projects', 'SELECT'),
    'Retired login can read projects directly';
  ASSERT has_function_privilege('service_role', 'public.bootstrap_local_viewer()', 'EXECUTE'),
    'Local server cannot bootstrap';
  ASSERT public.bootstrap_local_viewer() -> 'profile' ->> 'id' =
    '00000000-0000-0000-0000-000000000001', 'Bootstrap changed identity';
END $$;
ROLLBACK;
