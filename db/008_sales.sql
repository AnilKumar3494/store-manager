-- Sales: one sale = one invoice, a header (customer, dates, channel, payment) plus its lines (product, quantity, rate).
-- Saving a sale takes its quantities out of finished-goods stock (stock_ledger rows with ref_table 'sales').
-- The old prototype's dispatches table and its rows are left as they are. Nothing here is required.
-- Safe to run again and again.

CREATE TABLE IF NOT EXISTS sales (
  id               serial PRIMARY KEY,
  sale_date        date,
  invoice_no       text,             -- typed, or SI-NNNN from sale_seq when left empty
  customer_id      int,              -- master_items (kind customer)
  channel          text,             -- Online | Offline | Wholesale
  payment_status   text,             -- Paid | Unpaid | Partial
  dispatch_date    date,             -- the day the goods leave; the stock rows carry it (else the sale date)
  delivery_details text,
  remarks          text,
  -- worked out by the server from the lines, never typed
  subtotal         numeric(14,2),    -- qty x rate, all lines
  discount_total   numeric(14,2),
  gst_total        numeric(14,2),
  total_value      numeric(14,2),    -- subtotal - discount + GST
  posted           boolean NOT NULL DEFAULT false, -- true while the sale holds stock rows that do not add up to zero
  created_by       int,
  created_at       timestamptz NOT NULL DEFAULT now()
);
-- how the customer paid (added 2026-12-05, after the table was first made)
ALTER TABLE sales ADD COLUMN IF NOT EXISTS payment_mode text; -- Cash | Card | UPI
-- "total to charge": an extra discount before GST spread over the lines, and a round-off after GST (plus or minus)
ALTER TABLE sales ADD COLUMN IF NOT EXISTS extra_discount numeric(12,2);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS round_off numeric(12,2);

CREATE INDEX IF NOT EXISTS sales_date_idx ON sales(sale_date);
CREATE INDEX IF NOT EXISTS sales_customer_idx ON sales(customer_id);

-- Lines are rewritten as a set whenever the sale is saved (the audit log keeps the old and the new lines).
CREATE TABLE IF NOT EXISTS sale_lines (
  id             serial PRIMARY KEY,
  sale_id        int NOT NULL REFERENCES sales(id),
  line_no        int,
  product_id     int,                -- master_items (kind product)
  packaging_size text,               -- 500 ml | 1 litre | 5 litres | Bulk, or as typed
  qty            numeric(14,3),      -- in the product's unit (litre / kg)
  rate           numeric(12,2),      -- ₹ per unit
  discount       numeric(12,2),      -- ₹ off this line
  gst_pct        numeric(5,2),
  -- worked out by the server
  taxable        numeric(14,2),      -- qty x rate - discount
  gst_amount     numeric(14,2),
  amount         numeric(14,2)       -- taxable + GST
);
-- discount as a % of qty x rate (the server works out the ₹ into discount), and the Master data discount picked, if any
ALTER TABLE sale_lines ADD COLUMN IF NOT EXISTS discount_pct numeric(5,2);
ALTER TABLE sale_lines ADD COLUMN IF NOT EXISTS discount_id int; -- master_items (kind discount)
ALTER TABLE sale_lines ADD COLUMN IF NOT EXISTS extra_share numeric(12,2); -- this line's part of sales.extra_discount (worked out)

CREATE INDEX IF NOT EXISTS sale_lines_sale_idx ON sale_lines(sale_id);
CREATE INDEX IF NOT EXISTS sale_lines_product_idx ON sale_lines(product_id);

-- Invoice numbers SI-NNNN. The old dispatches used SI-0001 and SI-0002, so new ones start at SI-0003.
CREATE SEQUENCE IF NOT EXISTS sale_seq START 3;
