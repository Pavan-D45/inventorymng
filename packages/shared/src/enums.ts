/**
 * Domain values shared by every app.
 *
 * The web and mobile apps must not depend on Prisma, so the values are listed
 * here as plain constants. The backend has a test that fails if this list and
 * the Prisma schema ever disagree.
 *
 * Pattern: a readonly object plus a union type of its values. This gives
 * autocomplete (`Role.ADMIN`) and a type (`Role`) without TypeScript `enum`,
 * which does not work with the `isolatedModules` setting.
 */

export const Role = {
  ADMIN: 'ADMIN',
  EMPLOYEE: 'EMPLOYEE',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

export const EmployeeStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
} as const;
export type EmployeeStatus = (typeof EmployeeStatus)[keyof typeof EmployeeStatus];

export const ProductStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
} as const;
export type ProductStatus = (typeof ProductStatus)[keyof typeof ProductStatus];

/**
 * Where a unit of stock can be. EXTERNAL means "outside the business":
 * before it was received, or after it was sold or written off.
 * Balances are kept for SHOP and EMPLOYEE.
 */
export const LocationType = {
  SHOP: 'SHOP',
  EMPLOYEE: 'EMPLOYEE',
  EXTERNAL: 'EXTERNAL',
} as const;
export type LocationType = (typeof LocationType)[keyof typeof LocationType];

export const MovementType = {
  OPENING_STOCK: 'OPENING_STOCK',
  STOCK_RECEIVED: 'STOCK_RECEIVED',
  EMPLOYEE_ALLOCATION: 'EMPLOYEE_ALLOCATION',
  EMPLOYEE_RETURN: 'EMPLOYEE_RETURN',
  EMPLOYEE_SALE: 'EMPLOYEE_SALE',
  STOCK_ADJUSTMENT: 'STOCK_ADJUSTMENT',
} as const;
export type MovementType = (typeof MovementType)[keyof typeof MovementType];

/** How a customer paid the employee. */
export const PaymentMethod = {
  CASH: 'CASH',
  UPI: 'UPI',
  CARD: 'CARD',
  BANK_TRANSFER: 'BANK_TRANSFER',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

export const AllocationStatus = {
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type AllocationStatus = (typeof AllocationStatus)[keyof typeof AllocationStatus];
