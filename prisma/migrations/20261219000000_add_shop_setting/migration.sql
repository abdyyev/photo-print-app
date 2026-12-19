CREATE TABLE "ShopSetting" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "formatDimensions" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
