-- In-memory (pg-mem) only: pg-mem cannot hold NULLs in a UNIQUE index, while PostgreSQL allows
-- any number of NULLs there. Test coupons have no payment, so for local in-memory runs the
-- unique constraints on the payment link are dropped. Uniqueness for paid coupons is still
-- enforced by the application (issueCouponForVerifiedPaymentInTx checks before inserting).
-- NOT applied to real PostgreSQL.
ALTER TABLE subscription_coupons DROP CONSTRAINT IF EXISTS subscription_coupons_payment_transaction_id_key;
ALTER TABLE subscription_coupons DROP CONSTRAINT IF EXISTS subscription_coupons_razorpay_order_id_key;
ALTER TABLE subscription_coupons DROP CONSTRAINT IF EXISTS subscription_coupons_razorpay_payment_id_key;
