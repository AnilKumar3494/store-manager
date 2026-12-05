-- Production: photos of a batch (the moisture meter reading taken at production), kept like intake photos.
-- The picture itself is kept in the database. A photo the user removes is only archived; rows are never deleted.
-- Safe to run again and again.

CREATE TABLE IF NOT EXISTS batch_files (
  id          serial PRIMARY KEY,
  batch_id    int,                   -- batches.id; empty while the batch itself is not saved yet
  kind        text,                  -- moisture
  file_name   text,
  mime        text,                  -- e.g. image/jpeg
  size_bytes  int,
  bytes       bytea,
  archived_at timestamptz,           -- set when the user removes the photo
  created_by  int,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS batch_files_batch_idx ON batch_files(batch_id);

CREATE OR REPLACE FUNCTION forbid_row_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are archived, never deleted', TG_TABLE_NAME;
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS batch_files_no_delete ON batch_files;
CREATE TRIGGER batch_files_no_delete BEFORE DELETE ON batch_files
  FOR EACH ROW EXECUTE FUNCTION forbid_row_delete();
