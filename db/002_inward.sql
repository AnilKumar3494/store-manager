-- Raw material inward + the stock ledger. Safe to run again and again, and on top of the old prototype's tables.

-- One row per purchase / inward entry. Nothing is required: every business column may be empty.
CREATE TABLE IF NOT EXISTS inward (
  id                serial PRIMARY KEY,
  lot_no            text,            -- system-generated, LOT-0001
  purchase_date     date,
  invoice_no        text,
  material_id       int,             -- master_items (material)
  material_type     text,            -- Seed | Other material
  grade             text,            -- A | B | C
  qty_kg            numeric(14,3),
  moisture_pct      numeric(6,2),
  rate_per_kg       numeric(12,2),
  total_value       numeric(14,2),   -- calculated: net x rate
  supplier_id       int,             -- master_items (supplier)
  supplier_location text,
  vehicle_no        text,
  gross_kg          numeric(14,3),
  tare_kg           numeric(14,3),
  net_kg            numeric(14,3),
  quality_status    text,            -- Accepted | Rejected | Pending
  location_id       int,             -- master_items (location)
  remarks           text,
  posted            boolean NOT NULL DEFAULT false, -- true while this entry counts in stock
  created_by        int,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inward_date_idx ON inward(purchase_date);

CREATE SEQUENCE IF NOT EXISTS lot_seq;

-- Every stock movement, one row each. Closing stock of an item = sum of qty_delta.
-- Append-only: rows are never changed or removed; a correction is a new row.
CREATE TABLE IF NOT EXISTS stock_ledger (
  id         bigserial PRIMARY KEY,
  ts         timestamptz NOT NULL DEFAULT now(),
  entry_date date NOT NULL DEFAULT current_date,
  item_key   text NOT NULL,          -- raw:<materialId> | fg:<productId>
  qty_delta  numeric(14,3) NOT NULL, -- plus adds stock, minus removes it
  move_type  text NOT NULL,          -- inward | inward_correction | issue | output | dispatch | damage | adjust | ...
  ref_table  text,                   -- the entry that caused it, e.g. 'inward'
  ref_id     int,
  lot_id     int,
  batch_id   int,
  note       text,
  user_id    int
);
CREATE INDEX IF NOT EXISTS stock_ledger_item_idx ON stock_ledger(item_key, entry_date);
CREATE INDEX IF NOT EXISTS stock_ledger_ref_idx ON stock_ledger(ref_table, ref_id);

CREATE OR REPLACE FUNCTION forbid_ledger_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_ledger is append-only';
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS stock_ledger_no_update ON stock_ledger;
CREATE TRIGGER stock_ledger_no_update BEFORE UPDATE OR DELETE ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();
