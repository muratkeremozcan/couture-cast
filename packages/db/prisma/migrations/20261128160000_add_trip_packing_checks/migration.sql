CREATE TABLE "TripPackingCheck" (
    "trip_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "checked" BOOLEAN NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "TripPackingCheck_pkey" PRIMARY KEY ("trip_id", "kind", "item_id"),
    CONSTRAINT "TripPackingCheck_kind_check" CHECK ("kind" IN ('garment', 'catalog')),
    CONSTRAINT "TripPackingCheck_revision_check" CHECK ("revision" > 0),
    CONSTRAINT "TripPackingCheck_trip_id_user_id_fkey" FOREIGN KEY ("trip_id", "user_id") REFERENCES "Trip"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION
);

REVOKE ALL ON TABLE public."TripPackingCheck" FROM PUBLIC, anon, authenticated;
ALTER TABLE public."TripPackingCheck" ENABLE ROW LEVEL SECURITY;
