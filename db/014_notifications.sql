-- Notifications for admins (dev-notifications). Almost everything an admin is told about is worked out when read
-- (apps/api/src/notifications.ts); only two things are stored here. Rows are never deleted. Safe to run again and again.

-- "Request review" on an intake entry: anyone signed in asks an admin to look at it, with an optional note. Asking
-- again adds a row; the latest one counts. It stops being shown once the entry's quality status is no longer Needs review.
CREATE TABLE IF NOT EXISTS review_requests (
  id          serial PRIMARY KEY,
  intake_id   int,                   -- the intake entry (intake.id)
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  int                    -- who asked (users.id)
);
CREATE INDEX IF NOT EXISTS review_requests_intake_idx ON review_requests(intake_id, id);

-- Done / Undo, per admin: one row each time an admin marks a notification done or takes that back; the latest row of
-- that admin and that notification counts. `key` names the notification (e.g. review:12, low:raw:3:2650, unclosed:2026-12-20).
CREATE TABLE IF NOT EXISTS notification_marks (
  id          serial PRIMARY KEY,
  user_id     int,
  key         text,
  action      text,                  -- done | undo
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notification_marks_user_idx ON notification_marks(user_id, key, id);

-- the function exists since 007_batch_files.sql; made again here so this file also runs on its own
CREATE OR REPLACE FUNCTION forbid_row_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are archived, never deleted', TG_TABLE_NAME;
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS review_requests_no_delete ON review_requests;
CREATE TRIGGER review_requests_no_delete BEFORE DELETE ON review_requests FOR EACH ROW EXECUTE FUNCTION forbid_row_delete();
DROP TRIGGER IF EXISTS notification_marks_no_delete ON notification_marks;
CREATE TRIGGER notification_marks_no_delete BEFORE DELETE ON notification_marks FOR EACH ROW EXECUTE FUNCTION forbid_row_delete();
