-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- Monitor-photo scanning starts switched off (requested 2026-12-25).
INSERT INTO "AppSetting" ("key", "value") VALUES ('scanMonitorEnabled', 'false');
