-- Payments received against a sale: one row per payment (date, amount, type, note). Nothing is required.
-- The sale's amount_paid, payment_status and payment_mode are worked out from these by the server (syncPayments in
-- sales.ts): paid = the sum of the payments not removed; Paid when that covers the total, Partial when it is part of it,
-- Unpaid when nothing is paid and there is a total, nothing when there is no total either; payment_mode = the type of
-- the latest payment that has one. A payment is recorded straight away, on a final sale too (it is not a change to the invoice).
-- Rows are never deleted: one entered by mistake gets removed_at. Safe to run again and again.
DO $$
BEGIN
  IF to_regclass('sale_payments') IS NULL THEN
    CREATE TABLE sale_payments (
      id          serial PRIMARY KEY,
      sale_id     int NOT NULL REFERENCES sales(id),
      paid_on     date,
      amount      numeric(14,2),
      mode        text,             -- Cash | Card | UPI (PAYMENT_MODES), free text accepted
      note        text,
      created_by  int,              -- the user, once there are logins
      created_at  timestamptz NOT NULL DEFAULT now(),
      removed_at  timestamptz,      -- set instead of deleting
      removed_by  int
    );

    -- Only when the table is first made: what the sales already said becomes their first payment.
    -- Paid = one payment of the total, Partial = one payment of the amount paid; dated the sale's day.
    INSERT INTO sale_payments (sale_id, paid_on, amount, mode, note)
    SELECT id, COALESCE(sale_date, (created_at AT TIME ZONE 'Asia/Kolkata')::date),
           CASE WHEN payment_status = 'Paid' THEN total_value ELSE amount_paid END,
           payment_mode, 'Carried over from the payment status'
      FROM sales
     WHERE (payment_status = 'Paid' AND COALESCE(total_value, 0) <> 0)
        OR (payment_status = 'Partial' AND COALESCE(amount_paid, 0) <> 0)
     ORDER BY id;

    -- and every sale's paid amount, status and type worked out from the payments (the same rule as syncPayments)
    UPDATE sales s SET
      amount_paid = p.paid,
      payment_mode = p.mode,
      payment_status = CASE
        WHEN COALESCE(p.paid, 0) > 0 AND p.paid >= COALESCE(s.total_value, 0) THEN 'Paid'
        WHEN COALESCE(p.paid, 0) > 0 THEN 'Partial'
        WHEN COALESCE(s.total_value, 0) > 0 THEN 'Unpaid'
        ELSE NULL END
      FROM sales s2
      LEFT JOIN LATERAL (
        SELECT SUM(sp.amount) AS paid,
               (SELECT sp2.mode FROM sale_payments sp2 WHERE sp2.sale_id = s2.id AND sp2.removed_at IS NULL AND sp2.mode IS NOT NULL ORDER BY sp2.id DESC LIMIT 1) AS mode
          FROM sale_payments sp WHERE sp.sale_id = s2.id AND sp.removed_at IS NULL) p ON true
     WHERE s2.id = s.id;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS sale_payments_sale_idx ON sale_payments(sale_id);
-- payments are history: never deleted
DROP TRIGGER IF EXISTS sale_payments_no_delete ON sale_payments;
CREATE TRIGGER sale_payments_no_delete BEFORE DELETE ON sale_payments FOR EACH ROW EXECUTE FUNCTION forbid_row_delete();
