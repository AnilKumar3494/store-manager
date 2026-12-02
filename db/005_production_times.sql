-- Production: the real moment a batch started and ended. Safe to run again and again.
-- start_time / end_time (HH:MM text, the clock time as typed) stay as they are; these two hold the
-- same moments as date + time. Postgres keeps timestamptz in UTC and each device shows it in its own time.
ALTER TABLE batches
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS ended_at   timestamptz;

-- Batches entered before these columns existed: their clock times were typed in India.
UPDATE batches
   SET started_at = (production_date + start_time::time) AT TIME ZONE 'Asia/Kolkata'
 WHERE started_at IS NULL AND production_date IS NOT NULL
   AND start_time ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$';

-- An end before the start counts as past midnight (the same rule as total_minutes).
UPDATE batches
   SET ended_at = (production_date + end_time::time
                   + CASE WHEN start_time ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$'
                          THEN CASE WHEN end_time::time < start_time::time THEN interval '1 day' ELSE interval '0' END
                          ELSE interval '0' END) AT TIME ZONE 'Asia/Kolkata'
 WHERE ended_at IS NULL AND production_date IS NOT NULL
   AND end_time ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$';
