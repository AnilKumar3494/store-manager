-- Daily closing (dev-daily-closing): an admin closes a day after looking over its figures and counting the cash.
-- One row per Close Day or Reopen; the latest row of a day says where it stands (close = Closed, reopen = not closed),
-- so closing a day again adds a new row and the earlier ones stay as its history. Nothing is required: an empty
-- closing saves. Nothing is locked: records of a closed day stay editable; the app compares the day's figures now with
-- the snapshot kept here and says what changed after the closing.
-- (The old prototype's unused table daily_closings is left alone.) Rows are never deleted. Safe to run again and again.
CREATE TABLE IF NOT EXISTS day_closings (
  id             serial PRIMARY KEY,
  day            date,                 -- the India day closed
  action         text,                 -- close | reopen
  cash_counted   numeric(14,2),        -- the cash in hand counted by the person closing
  cash_expected  numeric(14,2),        -- the cash payments of that day as the system had them at that moment
  figures        jsonb,                -- the day's headline figures at that moment (to show what changed later)
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     int                   -- the user (users.id)
);
CREATE INDEX IF NOT EXISTS day_closings_day_idx ON day_closings(day, id);

-- the function exists since 007_batch_files.sql; made again here so this file also runs on its own
CREATE OR REPLACE FUNCTION forbid_row_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are archived, never deleted', TG_TABLE_NAME;
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS day_closings_no_delete ON day_closings;
CREATE TRIGGER day_closings_no_delete BEFORE DELETE ON day_closings
  FOR EACH ROW EXECUTE FUNCTION forbid_row_delete();
