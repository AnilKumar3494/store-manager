-- Finished goods by batch: every batch's oil and oil cake is its own lot of finished goods, so a sale can say which
-- batch it was taken from, and from there which seed lot and supplier. Safe to run again and again. Nothing required.
--
-- Stock rows already carry batch_id for a batch's own output; from now on sale rows (and adjustments made against
-- a batch) carry it too. Rows written before this have none and are never rewritten: when a batch's balance is
-- worked out, stock taken out without a batch comes off the oldest batches first (apps/api/src/fgLots.ts).

-- More than one source lot on a batch: [{ "lot_id": 12, "kg": 30 }, ...]. batches.lot_id stays the main lot and
-- takes whatever of the input quantity these do not.
ALTER TABLE batches ADD COLUMN IF NOT EXISTS extra_lots jsonb;

-- The quality check of a batch's output (oil and oil cake): Released | On hold | Rejected. Empty = not checked.
-- On hold and Rejected batches are not picked by themselves for a sale; picking one by hand shows a warning.
ALTER TABLE batches ADD COLUMN IF NOT EXISTS quality_status text;
ALTER TABLE batches ADD COLUMN IF NOT EXISTS quality_note text;

-- The batch a sale line is taken from first (picked on the form, or picked by itself: the oldest), and where its
-- quantity really came from, worked out by the server on every save: [{ "batch_id": 7, "qty": 15 }, ...]
-- (batch_id null = stock not tied to a batch).
ALTER TABLE sale_lines ADD COLUMN IF NOT EXISTS batch_id int;
ALTER TABLE sale_lines ADD COLUMN IF NOT EXISTS batch_split jsonb;

CREATE INDEX IF NOT EXISTS stock_ledger_batch_idx ON stock_ledger(batch_id);
CREATE INDEX IF NOT EXISTS stock_ledger_lot_idx ON stock_ledger(lot_id);
