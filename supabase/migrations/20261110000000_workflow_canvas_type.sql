ALTER TABLE public.canvases
  ADD COLUMN IF NOT EXISTS canvas_type text;

UPDATE public.canvases
SET canvas_type = 'excalidraw'
WHERE canvas_type IS NULL OR canvas_type = '';

ALTER TABLE public.canvases
  ALTER COLUMN canvas_type SET DEFAULT 'excalidraw',
  ALTER COLUMN canvas_type SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'canvases_canvas_type_check'
      AND conrelid = 'public.canvases'::regclass
  ) THEN
    ALTER TABLE public.canvases
      ADD CONSTRAINT canvases_canvas_type_check
      CHECK (canvas_type IN ('excalidraw', 'workflow'));
  END IF;
END
$$;
