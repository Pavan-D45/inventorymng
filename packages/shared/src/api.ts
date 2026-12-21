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
