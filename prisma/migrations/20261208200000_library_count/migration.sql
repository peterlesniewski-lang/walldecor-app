CREATE TABLE "LibraryCount" (
  "collectionId" INTEGER NOT NULL,
  "centerId" TEXT NOT NULL,
  "revision" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "countedBy" TEXT NOT NULL,
  "countedAt" DATETIME NOT NULL,
  "approvedBy" TEXT,
  "approvedAt" DATETIME,
  PRIMARY KEY ("collectionId", "centerId"),
  FOREIGN KEY ("collectionId") REFERENCES "LibraryCollection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
