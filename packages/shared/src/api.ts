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
