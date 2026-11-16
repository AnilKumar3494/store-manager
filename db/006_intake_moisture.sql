-- Raw material intake: sample moisture is back on the form (intake.moisture_pct, already there and unused),
-- and photos have a kind, so the moisture meter photo is kept apart from the invoice.
-- Safe to run again and again.

ALTER TABLE intake_files ADD COLUMN IF NOT EXISTS kind text;  -- invoice | moisture
UPDATE intake_files SET kind = 'invoice' WHERE kind IS NULL;  -- photos from before this were all invoices
