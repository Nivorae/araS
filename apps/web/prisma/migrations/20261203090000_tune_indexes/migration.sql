-- Transaction is only ever read as one user's rows by date: one composite index
-- replaces the two single-column ones.
-- DropIndex
DROP INDEX "Transaction_date_idx";

-- DropIndex
DROP INDEX "Transaction_userId_idx";

-- CreateIndex
CREATE INDEX "Transaction_userId_date_idx" ON "Transaction"("userId", "date");

-- Deleting a bank entry sets Dividend.bankEntryId to NULL (onDelete: SetNull),
-- which scanned every dividend without this.
-- CreateIndex
CREATE INDEX "Dividend_bankEntryId_idx" ON "Dividend"("bankEntryId");

-- No query filters on topCategory alone.
-- DropIndex
DROP INDEX "Entry_topCategory_idx";
