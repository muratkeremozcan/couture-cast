-- Story CC-8.5 AC3: the subscription read finds the member's newest recorded Stripe
-- subscription event to show a cancel before RevenueCat syncs. This keeps that lookup off a
-- table scan.
CREATE INDEX "BillingEvent_user_id_provider_occurred_at_idx" ON "BillingEvent"("user_id", "provider", "occurred_at");
