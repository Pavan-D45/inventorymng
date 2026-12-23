import type { PaymentMethod } from './enums.js';

/**
 * The shape of every error the API returns, so the web and mobile apps can
 * handle errors in one place.
 *
 * Example:
 * {
 *   "error": {
 *     "code": "INSUFFICIENT_STOCK",
 *     "message": "Only 12 units of Phone X are in the shop",
 *     "requestId": "6f0c..."
 *   }
 * }
 */
export interface ApiErrorBody {
  error: {
    /** Stable, machine-readable code. Apps branch on this, never on the message. */
    code: string;
    /** Human-readable explanation, safe to show to the user. */
    message: string;
    /** Extra information, such as which form fields failed validation. */
    details?: unknown;
    /** Matches the server log line for this request. */
    requestId?: string;
  };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'up' | 'down';
  uptimeSeconds: number;
  time: string;
}

// ---- Authentication (Stage 6) ----

/** The signed-in person, as the API describes them to a client. */
export interface AuthUser {
  id: string;
  login: string;
  role: 'ADMIN' | 'EMPLOYEE';
  /** True after an admin reset: the user must change the password first. */
  mustChangePassword: boolean;
  /** Present only for employees. */
  employee: { id: string; code: string; fullName: string } | null;
}

/** Response of POST /auth/login. */
export interface LoginResponse {
  token: string;
  /** ISO time after which the token stops working. */
  expiresAt: string;
  user: AuthUser;
}

/** Response of POST /auth/change-password: a fresh token for this device. */
export interface ChangePasswordResponse {
  token: string;
  expiresAt: string;
}

// ---- Catalogue (Stage 7) ----

/** Every list endpoint answers in this shape (design section 8.1). */
export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface CategoryDto {
  id: string;
  name: string;
  isActive: boolean;
  /** How many ACTIVE products are in this category. */
  activeProductCount: number;
}

export interface CategoryRef {
  id: string;
  name: string;
}

/** What an admin sees of a product. Money is a string: "14999.00". */
export interface ProductDto {
  id: string;
  name: string;
  price: string;
  lowStockLevel: number;
  status: 'ACTIVE' | 'INACTIVE';
  category: CategoryRef;
  /** Units in the shop. */
  shopStock: number;
  /** Units currently held by all employees together. */
  employeeStock: number;
  /** True when shopStock is at or below lowStockLevel (BR-05). */
  isLowStock: boolean;
}

/** One product with the breakdown of who holds it. */
export interface ProductDetailDto extends ProductDto {
  heldBy: { employeeId: string; code: string; fullName: string; quantity: number }[];
}

/** What an employee sees: names and prices only, never stock (Q4, BR-15). */
export interface ProductPublicDto {
  id: string;
  name: string;
  price: string;
  category: CategoryRef;
}

// ---- Employees (Stage 8) ----

export interface EmployeeDto {
  id: string;
  /** Readable ID, e.g. "EMP-0001". */
  code: string;
  fullName: string;
  phone: string;
  email: string | null;
  address: string | null;
  /** Calendar date, "YYYY-MM-DD". */
  joinedOn: string;
  status: 'ACTIVE' | 'INACTIVE';
  hasLogin: boolean;
  /** The login name, when the employee has one. */
  login: string | null;
  /** Units of stock the employee holds right now. */
  unitsHeld: number;
}

export interface EmployeeProfileDto extends EmployeeDto {
  /** What the held stock is worth at today's prices, e.g. "7500.00". */
  valueHeld: string;
  loginInfo: { mustChangePassword: boolean; lastLoginAt: string | null } | null;
}

export interface HeldStockItemDto {
  productId: string;
  name: string;
  price: string;
  quantity: number;
  value: string;
  /** Units of these the employee already entered as sold (US-26). */
  enteredSold: number;
}

export interface EmployeeLoginDto {
  id: string;
  login: string;
  role: 'EMPLOYEE';
  mustChangePassword: boolean;
}

// ---- Shop stock (Stage 9) ----

export type MovementTypeName =
  | 'OPENING_STOCK'
  | 'STOCK_RECEIVED'
  | 'EMPLOYEE_ALLOCATION'
  | 'EMPLOYEE_RETURN'
  | 'EMPLOYEE_SALE'
  | 'STOCK_ADJUSTMENT';

/** Result of opening stock, receiving or adjusting: one entry, many lines. */
export interface StockEntryResult {
  /** Groups the lines of this one entry in the history. */
  batchId: string;
  type: MovementTypeName;
  /** The receipt note, or the adjustment reason. */
  note: string | null;
  lines: {
    productId: string;
    name: string;
    quantity: number;
    /** Only for adjustments. */
    direction?: 'INCREASE' | 'DECREASE';
    /** Shop stock of this product after the entry. */
    shopStockAfter: number;
  }[];
}

export interface MovementDto {
  id: string;
  createdAt: string;
  type: MovementTypeName;
  quantity: number;
  from: 'SHOP' | 'EMPLOYEE' | 'EXTERNAL';
  to: 'SHOP' | 'EMPLOYEE' | 'EXTERNAL';
  product: { id: string; name: string };
  employee: { id: string; code: string; fullName: string } | null;
  /** The document this belongs to: an allocation, a return, or one stock entry. */
  reference: { type: 'ALLOCATION' | 'RETURN' | 'BATCH'; id: string; number: string | null } | null;
  notes: string | null;
  createdBy: { id: string; login: string };
}

// ---- Allocation (Stage 10) ----

export interface AllocationSummaryDto {
  id: string;
  /** Readable number, e.g. "ALC-000001". */
  number: string;
  /** Indian calendar date, "YYYY-MM-DD". */
  allocationDate: string;
  status: 'COMPLETED' | 'CANCELLED';
  employee: { id: string; code: string; fullName: string };
  productCount: number;
  totalUnits: number;
  notes: string | null;
  createdAt: string;
}

export interface AllocationDto extends AllocationSummaryDto {
  items: { productId: string; name: string; quantity: number }[];
  createdBy: { id: string; login: string };
  cancelledBy: { id: string; login: string } | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}

// ---- Daily return (Stage 11) ----

export interface ReturnSummaryDto {
  id: string;
  /** Readable number, e.g. "RET-000001". */
  number: string;
  /** Indian calendar date, "YYYY-MM-DD". */
  returnDate: string;
  employee: { id: string; code: string; fullName: string };
  productCount: number;
  totalHeldUnits: number;
  totalUnsoldUnits: number;
  totalSoldUnits: number;
  /** Money as a string with two decimals, from the prices stored on the lines. */
  totalSoldValue: string;
  /** What the employee entered: units, and the money received for them (BR-20). */
  totalEnteredSold: number;
  totalReceived: string;
  notes: string | null;
  createdAt: string;
}

export interface ReturnDto extends ReturnSummaryDto {
  items: {
    productId: string;
    name: string;
    held: number;
    unsold: number;
    sold: number;
    /** The price when the return was recorded; later price changes do not touch it. */
    unitPrice: string;
    soldValue: string;
    /** Units the employee entered as sold. Different from `sold`: something was not entered. */
    enteredSold: number;
    received: string;
  }[];
  createdBy: { id: string; login: string };
}

// ---- The employee's own view (Stage 12) ----

/** What an employee sees of their own documents: not which admin recorded them. */
export type MyAllocationDto = Omit<AllocationDto, 'createdBy' | 'cancelledBy'>;
export type MyReturnDto = Omit<ReturnDto, 'createdBy'>;

// ---- Sales and payments (Stage 12c) ----

export interface SaleDto {
  id: string;
  /** Indian calendar date, "YYYY-MM-DD". */
  saleDate: string;
  createdAt: string;
  employee: { id: string; code: string; fullName: string };
  product: { id: string; name: string };
  quantity: number;
  /** The list price at that moment (BR-18). */
  unitPrice: string;
  amount: string;
  paymentMethod: PaymentMethod;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** The return that covers this sale; from then on it is final. */
  return: { id: string; number: string } | null;
}

export type AmountByMethod = Record<PaymentMethod, string>;

/** Money received; cancelled sales do not count. */
export interface SalesSummaryDto {
  total: string;
  units: number;
  byMethod: AmountByMethod;
  /** Largest amount first. */
  byEmployee: {
    employee: { id: string; code: string; fullName: string };
    total: string;
    units: number;
    byMethod: AmountByMethod;
  }[];
}

/** A return where the sales entered do not match the units sold. */
export interface SalesGapDto {
  returnId: string;
  number: string;
  returnDate: string;
  employee: { id: string; code: string; fullName: string };
  /** Sold according to the count, but not entered. */
  missingUnits: number;
  missingValue: string;
  /** Entered as sold, but brought back. */
  extraUnits: number;
}

// ---- Dashboard (Stage 12b) ----

/** An employee who still holds stock allocated on an earlier day (BR-09). */
export interface NotReturnedDto {
  employee: { id: string; code: string; fullName: string };
  unitsHeld: number;
  /** Date of the first allocation not returned yet, "YYYY-MM-DD". */
  since: string;
}

export interface DashboardDto {
  /** Today in India, "YYYY-MM-DD". */
  date: string;
  activeProducts: number;
  shopUnits: number;
  activeEmployees: number;
  employeeUnits: number;
  /** Money received today (US-28). */
  received: Pick<SalesSummaryDto, 'total' | 'units' | 'byMethod'>;
  /** From the returns of the last 7 days, newest first. */
  salesGaps: SalesGapDto[];
  notReturned: NotReturnedDto[];
  /** The first 10; `total` says how many there are. */
  lowStock: { total: number; items: ProductDto[] };
  recentMovements: MovementDto[];
}
