-- CreateTable
CREATE TABLE "SampleLoan" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "centerId" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "issued" TEXT NOT NULL,
    "originalDue" TEXT NOT NULL,
    "deposit" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "staff" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "SampleLoan_centerId_fkey" FOREIGN KEY ("centerId") REFERENCES "CostCenter" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SampleLoanItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "loanId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "activeKey" TEXT,
    "returnedAtVersion" INTEGER,
    CONSTRAINT "SampleLoanItem_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "SampleLoan" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SampleLoanEvent" (
    "loanId" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "staff" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "newDue" TEXT,
    "refund" INTEGER NOT NULL DEFAULT 0,
    "method" TEXT,

    PRIMARY KEY ("loanId", "version"),
    CONSTRAINT "SampleLoanEvent_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "SampleLoan" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SampleLoan_centerId_issued_idx" ON "SampleLoan"("centerId", "issued");

-- CreateIndex
CREATE UNIQUE INDEX "SampleLoanItem_activeKey_key" ON "SampleLoanItem"("activeKey");

-- CreateIndex
CREATE INDEX "SampleLoanItem_loanId_idx" ON "SampleLoanItem"("loanId");
