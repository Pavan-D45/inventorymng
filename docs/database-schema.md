# Database schema reference

> **Generated** from the live PostgreSQL database by `npm run db:doc --workspace @em/backend`. Do not edit by hand: change a migration, apply it, and regenerate.

PostgreSQL 17.12 · 13 tables · 7 enums

Migrations applied:

- `20261214000000_init`
- `20261222000000_fix_ledger_trigger_errcode`
- `20261222000100_add_login_lockout`
- `20261223000000_add_stock_entries`
- `20261223010000_add_sales`
- `20261224000000_movements_page_index`

## Tables at a glance

| Table | Rows describe | Columns |
|---|---|---:|
| [`users`](#users) | Login accounts for admins and employees (US-01…04, NFR-01…04). | 12 |
| [`employees`](#employees) | The shop staff as business records. May be linked to a login (US-10…14). | 11 |
| [`categories`](#categories) | Product groups (US-05). | 5 |
| [`products`](#products) | The catalogue: name, category, price, low-stock level. No quantity here (US-06…09). | 8 |
| [`inventory_balances`](#inventory_balances) | Current quantity of each product in each place (SHOP or one EMPLOYEE). BR-04. | 6 |
| [`stock_movements`](#stock_movements) | The permanent, append-only history of every stock change. BR-02, BR-03, US-18. | 13 |
| [`stock_allocations`](#stock_allocations) | Morning allocation headers (US-19…21). | 12 |
| [`stock_allocation_items`](#stock_allocation_items) | The products and quantities of an allocation. | 4 |
| [`stock_returns`](#stock_returns) | Daily return headers (US-22, US-23). | 8 |
| [`stock_return_items`](#stock_return_items) | Per product: held, unsold, sold and the price that day (BR-10, BR-12). | 7 |
| [`sales`](#sales) | Each sale an employee entered and how the customer paid. Does not move stock (US-26…28). | 12 |
| [`stock_entries`](#stock_entries) | One row per opening stock, receipt or correction, so a repeated save counts once (BR-14). | 6 |
| [`document_counters`](#document_counters) | Hands out readable numbers (EMP-0001, ALC-000001, RET-000001) safely. | 2 |

## Enumerated types

| Type | Values |
|---|---|
| `AllocationStatus` | `COMPLETED`, `CANCELLED` |
| `EmployeeStatus` | `ACTIVE`, `INACTIVE` |
| `LocationType` | `SHOP`, `EMPLOYEE`, `EXTERNAL` |
| `MovementType` | `OPENING_STOCK`, `STOCK_RECEIVED`, `EMPLOYEE_ALLOCATION`, `EMPLOYEE_RETURN`, `EMPLOYEE_SALE`, `STOCK_ADJUSTMENT` |
| `PaymentMethod` | `CASH`, `UPI`, `CARD`, `BANK_TRANSFER` |
| `ProductStatus` | `ACTIVE`, `INACTIVE` |
| `Role` | `ADMIN`, `EMPLOYEE` |

## users

Login accounts for admins and employees (US-01…04, NFR-01…04).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `login` | citext | yes |  |
| `password_hash` | text | yes |  |
| `role` | "Role" | yes |  |
| `is_active` | boolean | yes | `true` |
| `must_change_password` | boolean | yes | `false` |
| `token_version` | integer | yes | `0` |
| `last_login_at` | timestamp(3) with time zone |  |  |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |
| `updated_at` | timestamp(3) with time zone | yes |  |
| `failed_login_count` | integer | yes | `0` |
| `locked_until` | timestamp(3) with time zone |  |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `users_failed_login_count_check` | CHECK | `CHECK ((failed_login_count >= 0))` |
| `users_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `users_login_key` | UNIQUE USING btree (login) |

## employees

The shop staff as business records. May be linked to a login (US-10…14).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `code` | text | yes |  |
| `user_id` | uuid |  |  |
| `full_name` | text | yes |  |
| `phone` | text | yes |  |
| `email` | citext |  |  |
| `address` | text |  |  |
| `joined_on` | date | yes |  |
| `status` | "EmployeeStatus" | yes | `'ACTIVE'::"EmployeeStatus"` |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |
| `updated_at` | timestamp(3) with time zone | yes |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `employees_user_id_fkey` | FOREIGN KEY | `FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `employees_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `employees_code_key` | UNIQUE USING btree (code) |
| `employees_email_key` | UNIQUE USING btree (email) |
| `employees_phone_key` | UNIQUE USING btree (phone) |
| `employees_status_idx` | USING btree (status) |
| `employees_user_id_key` | UNIQUE USING btree (user_id) |

## categories

Product groups (US-05).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `name` | citext | yes |  |
| `is_active` | boolean | yes | `true` |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |
| `updated_at` | timestamp(3) with time zone | yes |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `categories_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `categories_name_key` | UNIQUE USING btree (name) |

## products

The catalogue: name, category, price, low-stock level. No quantity here (US-06…09).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `name` | citext | yes |  |
| `category_id` | uuid | yes |  |
| `price` | numeric(12,2) | yes |  |
| `low_stock_level` | integer | yes | `0` |
| `status` | "ProductStatus" | yes | `'ACTIVE'::"ProductStatus"` |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |
| `updated_at` | timestamp(3) with time zone | yes |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `products_low_stock_level_check` | CHECK | `CHECK ((low_stock_level >= 0))` |
| `products_price_check` | CHECK | `CHECK ((price >= (0)::numeric))` |
| `products_category_id_fkey` | FOREIGN KEY | `FOREIGN KEY (category_id) REFERENCES categories(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `products_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `products_category_id_idx` | USING btree (category_id) |
| `products_name_key` | UNIQUE USING btree (name) |
| `products_status_idx` | USING btree (status) |

## inventory_balances

Current quantity of each product in each place (SHOP or one EMPLOYEE). BR-04.

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `product_id` | uuid | yes |  |
| `location` | "LocationType" | yes |  |
| `employee_id` | uuid |  |  |
| `quantity` | integer | yes | `0` |
| `updated_at` | timestamp(3) with time zone | yes |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `inventory_balances_employee_check` | CHECK | `CHECK (((location = 'EMPLOYEE'::"LocationType") = (employee_id IS NOT NULL)))` |
| `inventory_balances_location_check` | CHECK | `CHECK ((location <> 'EXTERNAL'::"LocationType"))` |
| `inventory_balances_quantity_check` | CHECK | `CHECK ((quantity >= 0))` |
| `inventory_balances_employee_id_fkey` | FOREIGN KEY | `FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `inventory_balances_product_id_fkey` | FOREIGN KEY | `FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `inventory_balances_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `inventory_balances_employee_id_idx` | USING btree (employee_id) |
| `inventory_balances_location_idx` | USING btree (location) |
| `inventory_balances_product_employee_key` | UNIQUE USING btree (product_id, employee_id) WHERE (employee_id IS NOT NULL) |
| `inventory_balances_product_location_key` | UNIQUE USING btree (product_id, location) WHERE (employee_id IS NULL) |

## stock_movements

The permanent, append-only history of every stock change. BR-02, BR-03, US-18.

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `product_id` | uuid | yes |  |
| `quantity` | integer | yes |  |
| `movement_type` | "MovementType" | yes |  |
| `source_location` | "LocationType" | yes |  |
| `destination_location` | "LocationType" | yes |  |
| `employee_id` | uuid |  |  |
| `allocation_id` | uuid |  |  |
| `return_id` | uuid |  |  |
| `batch_id` | uuid |  |  |
| `notes` | text |  |  |
| `created_by_id` | uuid | yes |  |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `stock_movements_direction_check` | CHECK | `CHECK ((source_location <> destination_location))` |
| `stock_movements_employee_check` | CHECK | `CHECK ((((source_location = 'EMPLOYEE'::"LocationType") OR (destination_location = 'EMPLOYEE'::"LocationType")) = (employee_id IS NOT NULL)))` |
| `stock_movements_quantity_check` | CHECK | `CHECK ((quantity > 0))` |
| `stock_movements_single_reference_check` | CHECK | `CHECK ((num_nonnulls(allocation_id, return_id, batch_id) <= 1))` |
| `stock_movements_allocation_id_fkey` | FOREIGN KEY | `FOREIGN KEY (allocation_id) REFERENCES stock_allocations(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_movements_created_by_id_fkey` | FOREIGN KEY | `FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_movements_employee_id_fkey` | FOREIGN KEY | `FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_movements_product_id_fkey` | FOREIGN KEY | `FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_movements_return_id_fkey` | FOREIGN KEY | `FOREIGN KEY (return_id) REFERENCES stock_returns(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_movements_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `stock_movements_allocation_id_idx` | USING btree (allocation_id) |
| `stock_movements_batch_id_idx` | USING btree (batch_id) |
| `stock_movements_created_at_id_idx` | USING btree (created_at, id) |
| `stock_movements_employee_id_created_at_idx` | USING btree (employee_id, created_at) |
| `stock_movements_movement_type_created_at_idx` | USING btree (movement_type, created_at) |
| `stock_movements_product_id_created_at_idx` | USING btree (product_id, created_at) |
| `stock_movements_return_id_idx` | USING btree (return_id) |

**Triggers**

- `stock_movements_append_only`: `CREATE TRIGGER stock_movements_append_only BEFORE DELETE OR UPDATE ON public.stock_movements FOR EACH ROW EXECUTE FUNCTION prevent_stock_movement_change()`

## stock_allocations

Morning allocation headers (US-19…21).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `number` | text | yes |  |
| `employee_id` | uuid | yes |  |
| `allocation_date` | date | yes |  |
| `notes` | text |  |  |
| `status` | "AllocationStatus" | yes | `'COMPLETED'::"AllocationStatus"` |
| `idempotency_key` | text | yes |  |
| `created_by_id` | uuid | yes |  |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |
| `cancelled_by_id` | uuid |  |  |
| `cancelled_at` | timestamp(3) with time zone |  |  |
| `cancel_reason` | text |  |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `stock_allocations_cancelled_by_id_fkey` | FOREIGN KEY | `FOREIGN KEY (cancelled_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_allocations_created_by_id_fkey` | FOREIGN KEY | `FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_allocations_employee_id_fkey` | FOREIGN KEY | `FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_allocations_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `stock_allocations_allocation_date_idx` | USING btree (allocation_date) |
| `stock_allocations_employee_id_allocation_date_idx` | USING btree (employee_id, allocation_date) |
| `stock_allocations_idempotency_key_key` | UNIQUE USING btree (idempotency_key) |
| `stock_allocations_number_key` | UNIQUE USING btree (number) |

## stock_allocation_items

The products and quantities of an allocation.

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `allocation_id` | uuid | yes |  |
| `product_id` | uuid | yes |  |
| `quantity` | integer | yes |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `stock_allocation_items_quantity_check` | CHECK | `CHECK ((quantity > 0))` |
| `stock_allocation_items_allocation_id_fkey` | FOREIGN KEY | `FOREIGN KEY (allocation_id) REFERENCES stock_allocations(id) ON UPDATE CASCADE ON DELETE CASCADE` |
| `stock_allocation_items_product_id_fkey` | FOREIGN KEY | `FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_allocation_items_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `stock_allocation_items_allocation_id_product_id_key` | UNIQUE USING btree (allocation_id, product_id) |
| `stock_allocation_items_product_id_idx` | USING btree (product_id) |

## stock_returns

Daily return headers (US-22, US-23).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `number` | text | yes |  |
| `employee_id` | uuid | yes |  |
| `return_date` | date | yes |  |
| `notes` | text |  |  |
| `idempotency_key` | text | yes |  |
| `created_by_id` | uuid | yes |  |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `stock_returns_created_by_id_fkey` | FOREIGN KEY | `FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_returns_employee_id_fkey` | FOREIGN KEY | `FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_returns_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `stock_returns_employee_id_return_date_idx` | USING btree (employee_id, return_date) |
| `stock_returns_idempotency_key_key` | UNIQUE USING btree (idempotency_key) |
| `stock_returns_number_key` | UNIQUE USING btree (number) |
| `stock_returns_return_date_idx` | USING btree (return_date) |

## stock_return_items

Per product: held, unsold, sold and the price that day (BR-10, BR-12).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `return_id` | uuid | yes |  |
| `product_id` | uuid | yes |  |
| `held_quantity` | integer | yes |  |
| `unsold_quantity` | integer | yes |  |
| `sold_quantity` | integer | yes |  |
| `unit_price` | numeric(12,2) | yes |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `stock_return_items_balance_check` | CHECK | `CHECK (((unsold_quantity + sold_quantity) = held_quantity))` |
| `stock_return_items_quantities_check` | CHECK | `CHECK (((held_quantity > 0) AND (unsold_quantity >= 0) AND (sold_quantity >= 0)))` |
| `stock_return_items_unit_price_check` | CHECK | `CHECK ((unit_price >= (0)::numeric))` |
| `stock_return_items_product_id_fkey` | FOREIGN KEY | `FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_return_items_return_id_fkey` | FOREIGN KEY | `FOREIGN KEY (return_id) REFERENCES stock_returns(id) ON UPDATE CASCADE ON DELETE CASCADE` |
| `stock_return_items_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `stock_return_items_product_id_idx` | USING btree (product_id) |
| `stock_return_items_return_id_product_id_key` | UNIQUE USING btree (return_id, product_id) |

## sales

Each sale an employee entered and how the customer paid. Does not move stock (US-26…28).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `employee_id` | uuid | yes |  |
| `product_id` | uuid | yes |  |
| `sale_date` | date | yes |  |
| `quantity` | integer | yes |  |
| `unit_price` | numeric(12,2) | yes |  |
| `payment_method` | "PaymentMethod" | yes |  |
| `idempotency_key` | text | yes |  |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |
| `cancelled_at` | timestamp(3) with time zone |  |  |
| `cancel_reason` | text |  |  |
| `return_id` | uuid |  |  |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `sales_cancel_check` | CHECK | `CHECK (((cancelled_at IS NULL) = (cancel_reason IS NULL)))` |
| `sales_cancelled_or_returned_check` | CHECK | `CHECK (((cancelled_at IS NULL) OR (return_id IS NULL)))` |
| `sales_quantity_check` | CHECK | `CHECK ((quantity > 0))` |
| `sales_unit_price_check` | CHECK | `CHECK ((unit_price >= (0)::numeric))` |
| `sales_employee_id_fkey` | FOREIGN KEY | `FOREIGN KEY (employee_id) REFERENCES employees(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `sales_product_id_fkey` | FOREIGN KEY | `FOREIGN KEY (product_id) REFERENCES products(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `sales_return_id_fkey` | FOREIGN KEY | `FOREIGN KEY (return_id) REFERENCES stock_returns(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `sales_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `sales_employee_id_sale_date_idx` | USING btree (employee_id, sale_date) |
| `sales_idempotency_key_key` | UNIQUE USING btree (idempotency_key) |
| `sales_product_id_idx` | USING btree (product_id) |
| `sales_return_id_idx` | USING btree (return_id) |
| `sales_sale_date_idx` | USING btree (sale_date) |

## stock_entries

One row per opening stock, receipt or correction, so a repeated save counts once (BR-14).

| Column | Type | Required | Default |
|---|---|:---:|---|
| `id` | uuid | yes |  |
| `idempotency_key` | text | yes |  |
| `request_hash` | text | yes |  |
| `result` | jsonb | yes |  |
| `created_by_id` | uuid | yes |  |
| `created_at` | timestamp(3) with time zone | yes | `CURRENT_TIMESTAMP` |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `stock_entries_created_by_id_fkey` | FOREIGN KEY | `FOREIGN KEY (created_by_id) REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT` |
| `stock_entries_pkey` | PRIMARY KEY | `PRIMARY KEY (id)` |

**Indexes**

| Name | Definition |
|---|---|
| `stock_entries_idempotency_key_key` | UNIQUE USING btree (idempotency_key) |

## document_counters

Hands out readable numbers (EMP-0001, ALC-000001, RET-000001) safely.

| Column | Type | Required | Default |
|---|---|:---:|---|
| `series` | text | yes |  |
| `last_value` | integer | yes | `0` |

**Constraints** (rules the database itself enforces)

| Name | Kind | Definition |
|---|---|---|
| `document_counters_last_value_check` | CHECK | `CHECK ((last_value >= 0))` |
| `document_counters_pkey` | PRIMARY KEY | `PRIMARY KEY (series)` |

