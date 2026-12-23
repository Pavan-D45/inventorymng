-- The history is sorted by time and then id. With both in one index, a page far
-- back is found in the index alone, instead of reading every newer row (NFR-12).
-- DropIndex
DROP INDEX "stock_movements_created_at_idx";

-- CreateIndex
CREATE INDEX "stock_movements_created_at_id_idx" ON "stock_movements"("created_at", "id");
