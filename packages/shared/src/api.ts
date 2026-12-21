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
