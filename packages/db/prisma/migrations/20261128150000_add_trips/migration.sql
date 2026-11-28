CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "destination_label" TEXT NOT NULL,
    "location_key" TEXT NOT NULL,
    "time_zone" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Trip_date_range_check" CHECK ("end_date" - "start_date" BETWEEN 0 AND 13)
);

CREATE TABLE "TripDaySelection" (
    "trip_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "saved_look_id" TEXT NOT NULL,

    CONSTRAINT "TripDaySelection_pkey" PRIMARY KEY ("trip_id", "date")
);

CREATE UNIQUE INDEX "Trip_id_user_id_key" ON "Trip"("id", "user_id");
CREATE UNIQUE INDEX "Trip_user_id_location_key_start_date_end_date_key" ON "Trip"("user_id", "location_key", "start_date", "end_date");
CREATE INDEX "Trip_user_id_start_date_id_idx" ON "Trip"("user_id", "start_date", "id");
CREATE INDEX "TripDaySelection_saved_look_id_user_id_idx" ON "TripDaySelection"("saved_look_id", "user_id");

ALTER TABLE "Trip" ADD CONSTRAINT "Trip_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TripDaySelection" ADD CONSTRAINT "TripDaySelection_trip_id_user_id_fkey" FOREIGN KEY ("trip_id", "user_id") REFERENCES "Trip"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "TripDaySelection" ADD CONSTRAINT "TripDaySelection_saved_look_id_user_id_fkey" FOREIGN KEY ("saved_look_id", "user_id") REFERENCES "SavedLook"("id", "user_id") ON DELETE CASCADE ON UPDATE NO ACTION;

REVOKE ALL ON TABLE public."Trip", public."TripDaySelection" FROM anon, authenticated;
ALTER TABLE public."Trip" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."TripDaySelection" ENABLE ROW LEVEL SECURITY;
