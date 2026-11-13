-- Production batches (Ganuga crushing). Safe to run again and again, and on top of the old prototype's table.
-- Stock movements of a batch live in stock_ledger (ref_table 'batches', ref_id = batch id).

-- One row per batch. Nothing is required: every business column may be empty.
CREATE TABLE IF NOT EXISTS batches (
  id               serial PRIMARY KEY,
  batch_no         text UNIQUE,     -- system-generated, B-YYYYMMDD-001
  production_date  date,
  ganuga_id        int,             -- master_items (ganuga)
  employee_id      int,             -- master_items (employee)
  bull_id          int,             -- master_items (bull)
  lot_id           int,             -- inward.id the material came from (traceability)
  material_id      int,             -- master_items (material)
  grade            text,
  input_qty_kg     numeric(14,3),   -- leaves raw stock
  input_moisture   numeric(6,2),
  start_time       text,            -- HH:MM
  end_time         text,            -- HH:MM
  total_minutes    int,             -- calculated from start and end
  oil_product_id   int,             -- master_items (product)
  oil_litres       numeric(14,3),   -- enters finished goods stock
  cake_product_id  int,             -- master_items (product)
  cake_kg          numeric(14,3),   -- enters finished goods stock
  wastage_kg       numeric(14,3),   -- information only
  damage_qty       numeric(14,3),   -- information only
  damage_reason    text,
  remarks          text,
  output_status    text NOT NULL DEFAULT 'none', -- posted while the batch holds stock rows, else none
  created_by       int,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- The old prototype's table already has all of these; this only fills gaps on a partial table.
ALTER TABLE batches
  ADD COLUMN IF NOT EXISTS batch_no         text,
  ADD COLUMN IF NOT EXISTS production_date  date,
  ADD COLUMN IF NOT EXISTS ganuga_id        int,
  ADD COLUMN IF NOT EXISTS employee_id      int,
  ADD COLUMN IF NOT EXISTS bull_id          int,
  ADD COLUMN IF NOT EXISTS lot_id           int,
  ADD COLUMN IF NOT EXISTS material_id      int,
  ADD COLUMN IF NOT EXISTS grade            text,
  ADD COLUMN IF NOT EXISTS input_qty_kg     numeric(14,3),
  ADD COLUMN IF NOT EXISTS input_moisture   numeric(6,2),
  ADD COLUMN IF NOT EXISTS start_time       text,
  ADD COLUMN IF NOT EXISTS end_time         text,
  ADD COLUMN IF NOT EXISTS total_minutes    int,
  ADD COLUMN IF NOT EXISTS oil_product_id   int,
  ADD COLUMN IF NOT EXISTS oil_litres       numeric(14,3),
  ADD COLUMN IF NOT EXISTS cake_product_id  int,
  ADD COLUMN IF NOT EXISTS cake_kg          numeric(14,3),
  ADD COLUMN IF NOT EXISTS wastage_kg       numeric(14,3),
  ADD COLUMN IF NOT EXISTS damage_qty       numeric(14,3),
  ADD COLUMN IF NOT EXISTS damage_reason    text,
  ADD COLUMN IF NOT EXISTS remarks          text,
  ADD COLUMN IF NOT EXISTS output_status    text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS created_by       int,
  ADD COLUMN IF NOT EXISTS created_at       timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS batches_date_idx ON batches(production_date);

CREATE SEQUENCE IF NOT EXISTS batch_seq;
