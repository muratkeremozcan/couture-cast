-- CreateTable
CREATE TABLE "WearLog" (
    "user_id" TEXT NOT NULL,
    "garment_id" TEXT NOT NULL,
    "worn_on" DATE NOT NULL,

    CONSTRAINT "WearLog_pkey" PRIMARY KEY ("user_id","garment_id","worn_on")
);

-- CreateTable
CREATE TABLE "WearLogAction" (
    "user_id" TEXT NOT NULL,
    "worn_on" DATE NOT NULL,
    "source_key" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "saved_look_id" TEXT NOT NULL,

    CONSTRAINT "WearLogAction_pkey" PRIMARY KEY ("user_id","worn_on","source_key")
);

-- CreateTable
CREATE TABLE "WearLogSource" (
    "user_id" TEXT NOT NULL,
    "garment_id" TEXT NOT NULL,
    "worn_on" DATE NOT NULL,
    "source_key" TEXT NOT NULL,

    CONSTRAINT "WearLogSource_pkey" PRIMARY KEY ("user_id","garment_id","worn_on","source_key")
);

-- CreateIndex
CREATE INDEX "WearLog_garment_id_user_id_idx" ON "WearLog"("garment_id", "user_id");

-- CreateIndex
CREATE INDEX "WearLog_user_id_worn_on_idx" ON "WearLog"("user_id", "worn_on");

-- CreateIndex
CREATE UNIQUE INDEX "WearLogAction_id_key" ON "WearLogAction"("id");

-- CreateIndex
CREATE UNIQUE INDEX "WearLogAction_user_id_saved_look_id_worn_on_key" ON "WearLogAction"("user_id", "saved_look_id", "worn_on");

-- CreateIndex
CREATE INDEX "WearLogSource_user_id_worn_on_source_key_idx" ON "WearLogSource"("user_id", "worn_on", "source_key");

-- AddForeignKey
ALTER TABLE "WearLog" ADD CONSTRAINT "WearLog_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WearLog" ADD CONSTRAINT "WearLog_garment_id_user_id_fkey" FOREIGN KEY ("garment_id", "user_id") REFERENCES "GarmentItem"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WearLogAction" ADD CONSTRAINT "WearLogAction_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WearLogAction" ADD CONSTRAINT "WearLogAction_saved_look_id_user_id_fkey" FOREIGN KEY ("saved_look_id", "user_id") REFERENCES "SavedLook"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WearLogSource" ADD CONSTRAINT "WearLogSource_user_id_garment_id_worn_on_fkey" FOREIGN KEY ("user_id", "garment_id", "worn_on") REFERENCES "WearLog"("user_id", "garment_id", "worn_on") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WearLogSource" ADD CONSTRAINT "WearLogSource_user_id_worn_on_source_key_fkey" FOREIGN KEY ("user_id", "worn_on", "source_key") REFERENCES "WearLogAction"("user_id", "worn_on", "source_key") ON DELETE CASCADE ON UPDATE CASCADE;

REVOKE ALL ON TABLE public."WearLog", public."WearLogAction", public."WearLogSource" FROM PUBLIC, anon, authenticated;
ALTER TABLE public."WearLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."WearLogAction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."WearLogSource" ENABLE ROW LEVEL SECURITY;
