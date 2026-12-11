-- Sales: amount paid on a part-paid sale, finalising a sale, and changes that wait for an admin's review.
-- Nothing here is required. Safe to run again and again.

-- what the customer has paid so far, used while the payment status is Partial (balance due = total - this)
ALTER TABLE sales ADD COLUMN IF NOT EXISTS amount_paid numeric(14,2);
-- set by "Finalise": from then on the sale is not saved directly, a change goes to review (change_requests)
ALTER TABLE sales ADD COLUMN IF NOT EXISTS finalized_at timestamptz;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS finalized_by int; -- the user, once there are logins

-- A change to a locked record, waiting for an admin. Applied only when approved; the record stays as it was until then.
-- Written for any kind of record (entity = 'sales' for now) so batches and intake can use it later.
CREATE TABLE IF NOT EXISTS change_requests (
  id            serial PRIMARY KEY,
  entity        text NOT NULL,          -- 'sales'
  entity_id     int NOT NULL,
  status        text NOT NULL DEFAULT 'pending', -- pending | approved | rejected | replaced (a newer request for the same record)
  changes       jsonb NOT NULL,         -- what would be saved: the same body the record's PUT takes
  snapshot      jsonb,                  -- the record as it was when the change was asked for (with its lines)
  reason        text,                   -- why, as typed by whoever asked
  requested_by  int,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  decided_by    int,
  decided_at    timestamptz,
  decision_note text
);
CREATE INDEX IF NOT EXISTS change_requests_entity_idx ON change_requests(entity, entity_id);
CREATE INDEX IF NOT EXISTS change_requests_status_idx ON change_requests(status);
-- requests are history: never deleted
DROP TRIGGER IF EXISTS change_requests_no_delete ON change_requests;
CREATE TRIGGER change_requests_no_delete BEFORE DELETE ON change_requests FOR EACH ROW EXECUTE FUNCTION forbid_row_delete();
