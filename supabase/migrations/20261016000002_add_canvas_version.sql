-- Add version column for optimistic locking
ALTER TABLE canvases
ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- Create index for version queries
CREATE INDEX IF NOT EXISTS idx_canvases_version ON canvases(id, version);

-- Add comment
COMMENT ON COLUMN canvases.version IS 'Optimistic lock version for concurrent updates';
