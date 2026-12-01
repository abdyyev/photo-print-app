-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3)
);

CREATE TABLE "PrintMask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "image" BYTEA NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "cropWidth" INTEGER NOT NULL,
    "cropHeight" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "PrintMask_shop_variantId_key" ON "PrintMask"("shop", "variantId");

CREATE TABLE "PrintUpload" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "originalId" TEXT NOT NULL,
    "originalFormat" TEXT,
    "previewId" TEXT NOT NULL,
    "previewFormat" TEXT,
    "placement" JSONB NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "PrintUpload_originalId_key" ON "PrintUpload"("originalId");
CREATE UNIQUE INDEX "PrintUpload_previewId_key" ON "PrintUpload"("previewId");
CREATE INDEX "PrintUpload_shop_createdAt_idx" ON "PrintUpload"("shop", "createdAt");
CREATE INDEX "PrintUpload_expiresAt_idx" ON "PrintUpload"("expiresAt");

CREATE TABLE "UploadQuota" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "touchedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "UploadAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "UploadAttempt_shop_createdAt_idx" ON "UploadAttempt"("shop", "createdAt");
