-- Oil store prototype schema. Nothing is required except primary keys and
-- the few columns the system itself needs (users.username, ledger quantities).

CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  username      text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  name          text,
  role          text NOT NULL DEFAULT 'store_manager', -- super_admin | admin | store_manager
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One generic table for all master data.
-- kind: material | supplier | ganuga | employee | bull | customer | product | location
CREATE TABLE IF NOT EXISTS master_items (
  id         serial PRIMARY KEY,
  kind       text NOT NULL,
  name       text,
  data       jsonb NOT NULL DEFAULT '{}'::jsonb,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS master_items_kind_idx ON master_items(kind);

-- Raw material purchase inward (each row is a lot)
CREATE TABLE IF NOT EXISTS inward (
  id               serial PRIMARY KEY,
  lot_no           text,
  purchase_date    date,
  invoice_no       text,
  material_id      int,
  material_type    text,
  grade            text,
  qty_kg           numeric(14,3),
  moisture_pct     numeric(6,2),
  rate_per_kg      numeric(12,2),
  total_value      numeric(14,2),
  supplier_id      int,
  supplier_location text,
  vehicle_no       text,
  gross_kg         numeric(14,3),
  tare_kg          numeric(14,3),
  net_kg           numeric(14,3),
  quality_status   text,           -- Accepted | Rejected | Pending
  location_id      int,
  remarks          text,
  posted           boolean NOT NULL DEFAULT false,
  created_by       int,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Ganuga issue + production batch (one row per batch)
CREATE TABLE IF NOT EXISTS batches (
  id               serial PRIMARY KEY,
  batch_no         text UNIQUE,
  production_date  date,
  ganuga_id        int,
  employee_id      int,
  bull_id          int,
  lot_id           int,            -- inward.id the material was issued from
  material_id      int,
  grade            text,
  input_qty_kg     numeric(14,3),
  input_moisture   numeric(6,2),
  start_time       text,
  end_time         text,
  total_minutes    int,
  oil_product_id   int,
  oil_litres       numeric(14,3),
  cake_product_id  int,
  cake_kg          numeric(14,3),
  wastage_kg       numeric(14,3),
  damage_qty       numeric(14,3),
  damage_reason    text,
  remarks          text,
  output_status    text NOT NULL DEFAULT 'none', -- none | pending | posted | rejected
  created_by       int,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dispatches (
  id               serial PRIMARY KEY,
  sales_date       date,
  invoice_no       text,
  customer_id      int,
  product_id       int,
  channel          text,           -- Online | Offline | Wholesale
  packaging_size   text,
  qty              numeric(14,3),
  unit_price       numeric(12,2),
  discount         numeric(12,2),
  gst_rate         numeric(5,2),
  total_value      numeric(14,2),
  dispatch_date    date,
  delivery_details text,
  payment_status   text,           -- Paid | Unpaid | Partial
  remarks          text,
  created_by       int,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Append-only stock ledger. item_key examples: 'raw:3' (material 3), 'fg:7' (product 7)
CREATE TABLE IF NOT EXISTS stock_ledger (
  id         bigserial PRIMARY KEY,
  ts         timestamptz NOT NULL DEFAULT now(),
  entry_date date NOT NULL DEFAULT current_date,
  item_key   text NOT NULL,
  qty_delta  numeric(14,3) NOT NULL,
  move_type  text NOT NULL,        -- inward | issue | return | output | dispatch | damage | adjust | closing_adjust | opening
  ref_table  text,
  ref_id     int,
  lot_id     int,
  batch_id   int,
  note       text,
  user_id    int
);
CREATE INDEX IF NOT EXISTS stock_ledger_item_idx ON stock_ledger(item_key, entry_date);

CREATE OR REPLACE FUNCTION forbid_ledger_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_ledger is append-only';
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS stock_ledger_no_update ON stock_ledger;
CREATE TRIGGER stock_ledger_no_update BEFORE UPDATE OR DELETE ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();

-- Approval requests. type: output | adjustment | override | closing
CREATE TABLE IF NOT EXISTS approvals (
  id           serial PRIMARY KEY,
  type         text,
  ref_table    text,
  ref_id       int,
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  status       text NOT NULL DEFAULT 'pending', -- pending | approved | rejected
  requested_by int,
  decided_by   int,
  decided_at   timestamptz,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS daily_closings (
  id           serial PRIMARY KEY,
  closing_date date,
  status       text NOT NULL DEFAULT 'submitted', -- submitted | approved | rejected
  lines        jsonb NOT NULL DEFAULT '[]'::jsonb,
  counted_by   text,
  verified_by  text,
  remarks      text,
  submitted_by int,
  approved_by  int,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         bigserial PRIMARY KEY,
  ts         timestamptz NOT NULL DEFAULT now(),
  user_id    int,
  action     text,
  entity     text,
  entity_id  int,
  old_value  jsonb,
  new_value  jsonb
);

CREATE SEQUENCE IF NOT EXISTS batch_seq;
CREATE SEQUENCE IF NOT EXISTS lot_seq;
