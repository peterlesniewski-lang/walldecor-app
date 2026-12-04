-- CreateTable
CREATE TABLE "LibraryCollection" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "brand" TEXT NOT NULL DEFAULT '',
    "aliases" TEXT NOT NULL DEFAULT '',
    "tags" TEXT NOT NULL DEFAULT '',
    "searchText" TEXT NOT NULL DEFAULT '',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "pul" TEXT NOT NULL DEFAULT 'unknown',
    "jag" TEXT NOT NULL DEFAULT 'unknown',
    "pulVerified" BOOLEAN NOT NULL DEFAULT false,
    "jagVerified" BOOLEAN NOT NULL DEFAULT false,
    "webHint" TEXT NOT NULL DEFAULT '',
    "menuHint" TEXT NOT NULL DEFAULT '',
    "review" TEXT NOT NULL DEFAULT '',
    "sourceKey" TEXT,
    "webStatus" TEXT NOT NULL DEFAULT '',
    "shopData" TEXT NOT NULL DEFAULT '',
    "editorial" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LibraryCopy" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "code" TEXT NOT NULL,
    "centerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "collectionId" INTEGER NOT NULL,
    CONSTRAINT "LibraryCopy_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "LibraryCollection" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LibraryCenter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "LibrarySource" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "key" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "sheet" TEXT NOT NULL,
    "row" INTEGER NOT NULL,
    "raw" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "collectionId" INTEGER,
    CONSTRAINT "LibrarySource_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "LibraryCollection" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LibraryAudit" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "LibrarySync" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "data" TEXT NOT NULL DEFAULT '',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LibraryRequest" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "centerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Additive migration preserves existing receipts, IDs and active name locks.
ALTER TABLE "SampleLoanItem" ADD COLUMN "copyId" INTEGER REFERENCES "LibraryCopy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SampleLoanItem" ADD COLUMN "copyCode" TEXT;
CREATE INDEX "SampleLoanItem_copyId_idx" ON "SampleLoanItem"("copyId");
-- SQLite partial unique indexes must be retained when rebuilding this table.
CREATE UNIQUE INDEX "SampleLoanItem_one_open_copy" ON "SampleLoanItem"("copyId")
WHERE "copyId" IS NOT NULL AND "returnedAtVersion" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "LibraryCollection_sourceKey_key" ON "LibraryCollection"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "LibraryCopy_code_key" ON "LibraryCopy"("code");

-- CreateIndex
CREATE INDEX "LibraryCopy_collectionId_idx" ON "LibraryCopy"("collectionId");

-- CreateIndex
CREATE INDEX "LibraryCopy_centerId_status_idx" ON "LibraryCopy"("centerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LibrarySource_key_key" ON "LibrarySource"("key");

-- CreateIndex
CREATE INDEX "LibrarySource_collectionId_idx" ON "LibrarySource"("collectionId");
