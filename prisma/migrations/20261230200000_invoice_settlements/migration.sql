-- Settlements of supplier documents: partial payments and corrections applied against invoices.
CREATE TABLE "InvoiceSettlement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoiceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "settledAt" DATETIME NOT NULL,
    "creditInvoiceId" TEXT,
    "accountId" TEXT,
    "accountAmount" REAL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvoiceSettlement_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "KsefInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "InvoiceSettlement_creditInvoiceId_fkey" FOREIGN KEY ("creditInvoiceId") REFERENCES "KsefInvoice" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "InvoiceSettlement_invoiceId_idx" ON "InvoiceSettlement"("invoiceId");
CREATE INDEX "InvoiceSettlement_creditInvoiceId_idx" ON "InvoiceSettlement"("creditInvoiceId");

ALTER TABLE "KsefInvoice" ADD COLUMN "settledAmount" REAL NOT NULL DEFAULT 0;

-- Payments marked on 29–30.12.2026 recorded the paying account on the invoice itself. Move
-- them into settlements, so undoing them keeps returning the money to the same account.
INSERT INTO "InvoiceSettlement" ("id", "invoiceId", "kind", "amount", "settledAt", "accountId", "accountAmount", "createdBy", "createdAt")
SELECT 'mig' || lower(hex(randomblob(11))), "id", 'PAYMENT', "grossAmount", COALESCE("paidAt", "updatedAt"), "paidFromAccountId", "paidFromAmount", 'migracja', COALESCE("paidAt", "updatedAt")
FROM "KsefInvoice"
WHERE "paymentStatus" = 'PAID' AND "paidFromAccountId" IS NOT NULL AND "paidFromAmount" IS NOT NULL;

UPDATE "KsefInvoice" SET "settledAmount" = "grossAmount"
WHERE "paymentStatus" = 'PAID' AND "paidFromAccountId" IS NOT NULL AND "paidFromAmount" IS NOT NULL;

UPDATE "KsefInvoice" SET "paidFromAccountId" = NULL, "paidFromAmount" = NULL
WHERE "paidFromAccountId" IS NOT NULL OR "paidFromAmount" IS NOT NULL;
