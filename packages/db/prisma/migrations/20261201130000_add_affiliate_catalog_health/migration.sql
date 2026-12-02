-- Story 8.4: the latest affiliate catalog validation result per offer and per
-- partner. The weekly `affiliate-catalog-validation` worker job writes both
-- tables; the click-time guard writes an offer row when it rejects a resolved
-- URL. Every catalog read skips a subject whose latest result is unavailable.
-- A subject with no row has not been validated yet and counts as available.

CREATE TABLE "AffiliateOfferHealth" (
    "offer_id" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL,
    "failure_reason" TEXT,
    "checked_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AffiliateOfferHealth_pkey" PRIMARY KEY ("offer_id"),
    -- The `AffiliateRedirectRejection` values of the shared validator, and
    -- nothing else: the row never carries the template, URL or token. The
    -- explicit IS NOT NULL matters: `NULL IN (...)` is unknown, and a CHECK
    -- accepts unknown, so without it an unavailable row could carry no reason.
    CONSTRAINT "AffiliateOfferHealth_failure_reason_check" CHECK (
        ("available" AND "failure_reason" IS NULL)
        OR (
            NOT "available"
            AND "failure_reason" IS NOT NULL
            AND "failure_reason" IN (
                'missing_placeholder',
                'token_in_authority',
                'unparseable',
                'not_https',
                'has_userinfo',
                'host_not_allowed'
            )
        )
    ),
    CONSTRAINT "AffiliateOfferHealth_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "AffiliateOffer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "CommercePartnerHealth" (
    "partner_id" TEXT NOT NULL,
    "available" BOOLEAN NOT NULL,
    "failure_reason" TEXT,
    "entries_checked" INTEGER NOT NULL,
    "entries_failed" INTEGER NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommercePartnerHealth_pkey" PRIMARY KEY ("partner_id"),
    CONSTRAINT "CommercePartnerHealth_failure_reason_check" CHECK (
        ("available" AND "failure_reason" IS NULL)
        OR (
            NOT "available"
            AND "failure_reason" IS NOT NULL
            AND "failure_reason" = 'invalid_allowed_host'
        )
    ),
    CONSTRAINT "CommercePartnerHealth_entries_check" CHECK (
        "entries_checked" >= 0
        AND "entries_failed" >= 0
        AND "entries_failed" <= "entries_checked"
    ),
    CONSTRAINT "CommercePartnerHealth_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "CommercePartner"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- ---------------------------------------------------------------------------
-- RLS: like the catalog, unreachable by the authenticated and anon roles.
-- Only the API and the worker (service role) read or write these rows.
-- ---------------------------------------------------------------------------
ALTER TABLE public."AffiliateOfferHealth" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."AffiliateOfferHealth" FROM PUBLIC, anon, authenticated;

ALTER TABLE public."CommercePartnerHealth" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."CommercePartnerHealth" FROM PUBLIC, anon, authenticated;
