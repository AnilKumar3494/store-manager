-- Master data: one table for every kind of list (materials, suppliers, Ganugas, ...).
-- Safe to run again and again.
CREATE TABLE IF NOT EXISTS master_items (
  id         serial PRIMARY KEY,
  kind       text,                               -- material | supplier | ganuga | employee | bull | customer | product | location
  name       text,
  data       jsonb NOT NULL DEFAULT '{}'::jsonb, -- extra fields per kind, all optional
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE master_items ALTER COLUMN kind DROP NOT NULL; -- older databases had it NOT NULL
CREATE INDEX IF NOT EXISTS master_items_kind_idx ON master_items(kind);

-- Who changed what. Written by every create / update.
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
