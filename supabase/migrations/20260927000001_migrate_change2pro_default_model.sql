-- Move the previous change2pro default to the currently configured model.
-- This is intentionally exact so unrelated workspace model choices are preserved.
UPDATE public.workspace_settings
SET default_model = 'change2pro/responses:gpt-6-sol'
WHERE default_model = 'change2pro/responses:gpt-6-astra';
