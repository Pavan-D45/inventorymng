-- What employees sold and how the customer paid (US-26 to US-28).
-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'CARD', 'BANK_TRANSFER');

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "sale_date" DATE NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "return_id" UUID,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_idempotency_key_key" ON "sales"("idempotency_key");

-- CreateIndex
CREATE INDEX "sales_employee_id_sale_date_idx" ON "sales"("employee_id", "sale_date");

-- CreateIndex
CREATE INDEX "sales_sale_date_idx" ON "sales"("sale_date");

-- CreateIndex
CREATE INDEX "sales_product_id_idx" ON "sales"("product_id");

-- CreateIndex
CREATE INDEX "sales_return_id_idx" ON "sales"("return_id");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "stock_returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Rules written by hand: Prisma cannot express CHECK constraints.
ALTER TABLE "sales"
  ADD CONSTRAINT "sales_quantity_check"
    CHECK ("quantity" > 0),
  ADD CONSTRAINT "sales_unit_price_check"
    CHECK ("unit_price" >= 0),
  -- Cancelled always comes with a reason, and a reason only with cancelled.
  ADD CONSTRAINT "sales_cancel_check"
    CHECK (("cancelled_at" IS NULL) = ("cancel_reason" IS NULL)),
  -- A return never claims a cancelled sale, and a claimed sale cannot be cancelled (BR-19).
  ADD CONSTRAINT "sales_cancelled_or_returned_check"
    CHECK ("cancelled_at" IS NULL OR "return_id" IS NULL);
