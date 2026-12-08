-- CreateTable
CREATE TABLE "DisplaySalon" (
    "centerId" TEXT NOT NULL PRIMARY KEY,
    "enabled" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "DisplayStation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "centerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "deviceTokenHash" TEXT,
    "lastSeenAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DisplayPairing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "claimHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "stationId" TEXT,
    "pairedAt" DATETIME,
    "redeemedAt" DATETIME,
    CONSTRAINT "DisplayPairing_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "DisplayStation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CustomerDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "centerId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reference" TEXT,
    "purpose" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "loanId" INTEGER,
    "loanVersion" INTEGER,
    "originalHash" TEXT,
    "previewHash" TEXT NOT NULL,
    "pageCount" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DisplaySession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "stationId" TEXT NOT NULL,
    "activeSlot" TEXT,
    "documentId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "shownAt" DATETIME,
    "ackRevision" INTEGER,
    "statement" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "closedAt" DATETIME,
    CONSTRAINT "DisplaySession_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "DisplayStation" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "DisplaySession_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "CustomerDocument" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DocumentConfirmation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "signer" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "previewHash" TEXT NOT NULL,
    "signedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signature" BLOB,
    "status" TEXT NOT NULL,
    "processingId" TEXT,
    "processingUntil" DATETIME,
    "signedHash" TEXT,
    CONSTRAINT "DocumentConfirmation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "DisplaySession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DownloadGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "pdfHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "phoneTokenHash" TEXT,
    "redeemedAt" DATETIME,
    "phoneExpiresAt" DATETIME,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DownloadGrant_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "DisplaySession" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DisplayEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "centerId" TEXT NOT NULL,
    "stationId" TEXT,
    "sessionId" TEXT,
    "documentId" TEXT,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "DisplayStation_deviceTokenHash_key" ON "DisplayStation"("deviceTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "DisplayStation_centerId_name_key" ON "DisplayStation"("centerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "DisplayPairing_claimHash_key" ON "DisplayPairing"("claimHash");

-- CreateIndex
CREATE UNIQUE INDEX "DisplayPairing_codeHash_key" ON "DisplayPairing"("codeHash");

-- CreateIndex
CREATE INDEX "DisplayPairing_expiresAt_idx" ON "DisplayPairing"("expiresAt");

-- CreateIndex
CREATE INDEX "CustomerDocument_centerId_createdAt_idx" ON "CustomerDocument"("centerId", "createdAt");

-- CreateIndex
CREATE INDEX "CustomerDocument_loanId_loanVersion_idx" ON "CustomerDocument"("loanId", "loanVersion");

-- CreateIndex
CREATE UNIQUE INDEX "DisplaySession_activeSlot_key" ON "DisplaySession"("activeSlot");

-- CreateIndex
CREATE INDEX "DisplaySession_stationId_createdAt_idx" ON "DisplaySession"("stationId", "createdAt");

-- CreateIndex
CREATE INDEX "DisplaySession_documentId_idx" ON "DisplaySession"("documentId");

-- CreateIndex
CREATE INDEX "DisplaySession_expiresAt_idx" ON "DisplaySession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentConfirmation_sessionId_key" ON "DocumentConfirmation"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentConfirmation_subject_key" ON "DocumentConfirmation"("subject");

-- CreateIndex
CREATE UNIQUE INDEX "DownloadGrant_tokenHash_key" ON "DownloadGrant"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "DownloadGrant_phoneTokenHash_key" ON "DownloadGrant"("phoneTokenHash");

-- CreateIndex
CREATE INDEX "DownloadGrant_sessionId_createdAt_idx" ON "DownloadGrant"("sessionId", "createdAt");

-- CreateIndex
CREATE INDEX "DownloadGrant_expiresAt_idx" ON "DownloadGrant"("expiresAt");

-- CreateIndex
CREATE INDEX "DisplayEvent_centerId_createdAt_idx" ON "DisplayEvent"("centerId", "createdAt");
