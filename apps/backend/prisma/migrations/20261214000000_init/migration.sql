-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "LocationType" AS ENUM ('SHOP', 'EMPLOYEE', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('OPENING_STOCK', 'STOCK_RECEIVED', 'EMPLOYEE_ALLOCATION', 'EMPLOYEE_RETURN', 'EMPLOYEE_SALE', 'STOCK_ADJUSTMENT');

-- CreateEnum
CREATE TYPE "AllocationStatus" AS ENUM ('COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "login" CITEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "user_id" UUID,
    "full_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" CITEXT,
    "address" TEXT,
    "joined_on" DATE NOT NULL,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "name" CITEXT NOT NULL,
    "category_id" UUID NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "low_stock_level" INTEGER NOT NULL DEFAULT 0,
    "status" "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_balances" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "location" "LocationType" NOT NULL,
    "employee_id" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_allocations" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "allocation_date" DATE NOT NULL,
    "notes" TEXT,
    "status" "AllocationStatus" NOT NULL DEFAULT 'COMPLETED',
    "idempotency_key" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelled_by_id" UUID,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,

    CONSTRAINT "stock_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_allocation_items" (
    "id" UUID NOT NULL,
    "allocation_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "stock_allocation_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_returns" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "employee_id" UUID NOT NULL,
    "return_date" DATE NOT NULL,
    "notes" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_return_items" (
    "id" UUID NOT NULL,
    "return_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "held_quantity" INTEGER NOT NULL,
    "unsold_quantity" INTEGER NOT NULL,
    "sold_quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "stock_return_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "movement_type" "MovementType" NOT NULL,
    "source_location" "LocationType" NOT NULL,
    "destination_location" "LocationType" NOT NULL,
    "employee_id" UUID,
    "allocation_id" UUID,
    "return_id" UUID,
    "batch_id" UUID,
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_counters" (
    "series" TEXT NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "document_counters_pkey" PRIMARY KEY ("series")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_login_key" ON "users"("login");

-- CreateIndex
CREATE UNIQUE INDEX "employees_code_key" ON "employees"("code");

-- CreateIndex
CREATE UNIQUE INDEX "employees_user_id_key" ON "employees"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_phone_key" ON "employees"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "employees_email_key" ON "employees"("email");

-- CreateIndex
CREATE INDEX "employees_status_idx" ON "employees"("status");

-- CreateIndex
CREATE UNIQUE INDEX "categories_name_key" ON "categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "products_name_key" ON "products"("name");

-- CreateIndex
CREATE INDEX "products_category_id_idx" ON "products"("category_id");

-- CreateIndex
CREATE INDEX "products_status_idx" ON "products"("status");

-- CreateIndex
CREATE INDEX "inventory_balances_employee_id_idx" ON "inventory_balances"("employee_id");

-- CreateIndex
CREATE INDEX "inventory_balances_location_idx" ON "inventory_balances"("location");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_balances_product_location_key" ON "inventory_balances"("product_id", "location") WHERE (employee_id IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "inventory_balances_product_employee_key" ON "inventory_balances"("product_id", "employee_id") WHERE (employee_id IS NOT NULL);

-- CreateIndex
CREATE UNIQUE INDEX "stock_allocations_number_key" ON "stock_allocations"("number");

-- CreateIndex
CREATE UNIQUE INDEX "stock_allocations_idempotency_key_key" ON "stock_allocations"("idempotency_key");

-- CreateIndex
CREATE INDEX "stock_allocations_employee_id_allocation_date_idx" ON "stock_allocations"("employee_id", "allocation_date");

-- CreateIndex
CREATE INDEX "stock_allocations_allocation_date_idx" ON "stock_allocations"("allocation_date");

-- CreateIndex
CREATE INDEX "stock_allocation_items_product_id_idx" ON "stock_allocation_items"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_allocation_items_allocation_id_product_id_key" ON "stock_allocation_items"("allocation_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_returns_number_key" ON "stock_returns"("number");

-- CreateIndex
CREATE UNIQUE INDEX "stock_returns_idempotency_key_key" ON "stock_returns"("idempotency_key");

-- CreateIndex
CREATE INDEX "stock_returns_employee_id_return_date_idx" ON "stock_returns"("employee_id", "return_date");

-- CreateIndex
CREATE INDEX "stock_returns_return_date_idx" ON "stock_returns"("return_date");

-- CreateIndex
CREATE INDEX "stock_return_items_product_id_idx" ON "stock_return_items"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_return_items_return_id_product_id_key" ON "stock_return_items"("return_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_movements_product_id_created_at_idx" ON "stock_movements"("product_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_employee_id_created_at_idx" ON "stock_movements"("employee_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_created_at_idx" ON "stock_movements"("created_at");

-- CreateIndex
CREATE INDEX "stock_movements_movement_type_created_at_idx" ON "stock_movements"("movement_type", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_allocation_id_idx" ON "stock_movements"("allocation_id");

-- CreateIndex
CREATE INDEX "stock_movements_return_id_idx" ON "stock_movements"("return_id");

-- CreateIndex
CREATE INDEX "stock_movements_batch_id_idx" ON "stock_movements"("batch_id");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocations" ADD CONSTRAINT "stock_allocations_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocation_items" ADD CONSTRAINT "stock_allocation_items_allocation_id_fkey" FOREIGN KEY ("allocation_id") REFERENCES "stock_allocations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_allocation_items" ADD CONSTRAINT "stock_allocation_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_returns" ADD CONSTRAINT "stock_returns_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_returns" ADD CONSTRAINT "stock_returns_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_return_items" ADD CONSTRAINT "stock_return_items_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "stock_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_return_items" ADD CONSTRAINT "stock_return_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_allocation_id_fkey" FOREIGN KEY ("allocation_id") REFERENCES "stock_allocations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_return_id_fkey" FOREIGN KEY ("return_id") REFERENCES "stock_returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- =============================================================================
-- HAND-WRITTEN SECTION
-- Rules Prisma's schema language cannot express. They are the last line of
-- defence: the services check these rules first and return friendly errors,
-- but if a bug ever slips through, the database refuses the bad data.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Balances can never go negative.
-- ---------------------------------------------------------------------------
ALTER TABLE "inventory_balances"
  ADD CONSTRAINT "inventory_balances_quantity_check"
    CHECK ("quantity" >= 0),
  -- An employee is named exactly when the location is EMPLOYEE.
  ADD CONSTRAINT "inventory_balances_employee_check"
    CHECK (("location" = 'EMPLOYEE') = ("employee_id" IS NOT NULL)),
  -- EXTERNAL means "not ours", so it never has a balance.
  ADD CONSTRAINT "inventory_balances_location_check"
    CHECK ("location" <> 'EXTERNAL');

-- ---------------------------------------------------------------------------
-- Ledger rows: positive quantity, a real move, and an employee whenever one
-- side of the move is an employee.
-- ---------------------------------------------------------------------------
ALTER TABLE "stock_movements"
  ADD CONSTRAINT "stock_movements_quantity_check"
    CHECK ("quantity" > 0),
  ADD CONSTRAINT "stock_movements_direction_check"
    CHECK ("source_location" <> "destination_location"),
  ADD CONSTRAINT "stock_movements_employee_check"
    CHECK (
      ("source_location" = 'EMPLOYEE' OR "destination_location" = 'EMPLOYEE')
      = ("employee_id" IS NOT NULL)
    ),
  -- A movement points to at most one source document.
  ADD CONSTRAINT "stock_movements_single_reference_check"
    CHECK (num_nonnulls("allocation_id", "return_id", "batch_id") <= 1);

-- ---------------------------------------------------------------------------
-- Document lines
-- ---------------------------------------------------------------------------
ALTER TABLE "stock_allocation_items"
  ADD CONSTRAINT "stock_allocation_items_quantity_check"
    CHECK ("quantity" > 0);

-- Every unit the employee held is either unsold or sold, never both.
ALTER TABLE "stock_return_items"
  ADD CONSTRAINT "stock_return_items_quantities_check"
    CHECK (
      "held_quantity" > 0
      AND "unsold_quantity" >= 0
      AND "sold_quantity" >= 0
    ),
  ADD CONSTRAINT "stock_return_items_balance_check"
    CHECK ("unsold_quantity" + "sold_quantity" = "held_quantity"),
  ADD CONSTRAINT "stock_return_items_unit_price_check"
    CHECK ("unit_price" >= 0);

-- ---------------------------------------------------------------------------
-- Products and counters
-- ---------------------------------------------------------------------------
ALTER TABLE "products"
  ADD CONSTRAINT "products_price_check"
    CHECK ("price" >= 0),
  ADD CONSTRAINT "products_low_stock_level_check"
    CHECK ("low_stock_level" >= 0);

ALTER TABLE "document_counters"
  ADD CONSTRAINT "document_counters_last_value_check"
    CHECK ("last_value" >= 0);

-- ---------------------------------------------------------------------------
-- The stock ledger is append-only.
-- Any UPDATE or DELETE on stock_movements is refused by the database itself,
-- whatever code or tool attempts it. Corrections are new movements.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "prevent_stock_movement_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only: % is not allowed', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "stock_movements_append_only"
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "prevent_stock_movement_change"();
