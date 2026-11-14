-- Raw material intake: invoice photos, and the new name for the "Pending" quality status.
-- Safe to run again and again.

-- "Pending" is now called "Needs review".
UPDATE intake SET quality_status = 'Needs review' WHERE quality_status = 'Pending';

-- Photos of the purchase invoice. The picture itself is kept in the database.
-- A photo the user removes is only archived (archived_at is set); rows are never deleted.
CREATE TABLE IF NOT EXISTS intake_files (
  id          serial PRIMARY KEY,
  intake_id   int,                   -- intake.id; empty while the entry itself is not saved yet
  file_name   text,
  mime        text,                  -- e.g. image/jpeg
  size_bytes  int,
  bytes       bytea,
  archived_at timestamptz,           -- set when the user removes the photo
  created_by  int,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS intake_files_intake_idx ON intake_files(intake_id);

CREATE OR REPLACE FUNCTION forbid_file_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'intake_files rows are archived, never deleted';
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS intake_files_no_delete ON intake_files;
CREATE TRIGGER intake_files_no_delete BEFORE DELETE ON intake_files
  FOR EACH ROW EXECUTE FUNCTION forbid_file_delete();
