-- Paying a supplier invoice can reduce a cash account balance; the invoice remembers the
-- account and amount so that undoing the payment returns it, and the balance history says why.
ALTER TABLE "KsefInvoice" ADD COLUMN "paidFromAccountId" TEXT;
ALTER TABLE "KsefInvoice" ADD COLUMN "paidFromAmount" REAL;
ALTER TABLE "CashBalanceHistory" ADD COLUMN "reason" TEXT;
ALTER TABLE "CashBalanceHistory" ADD COLUMN "invoiceId" TEXT;
