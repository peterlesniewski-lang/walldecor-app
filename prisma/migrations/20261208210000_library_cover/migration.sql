CREATE TABLE "LibraryCover" (
  "collectionId" INTEGER NOT NULL PRIMARY KEY,
  "revision" TEXT NOT NULL,
  "thumbnail" BLOB NOT NULL,
  "photo" BLOB NOT NULL,
  FOREIGN KEY ("collectionId") REFERENCES "LibraryCollection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "LibraryCover_revision_key" ON "LibraryCover"("revision");
