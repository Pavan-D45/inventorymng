/** Who is making the request, attached by authenticate() as `req.auth`. */
export interface AuthContext {
  userId: string;
  role: 'ADMIN' | 'EMPLOYEE';
  /** Set when the user is an employee; used by the /me endpoints (BR-15). */
  employeeId: string | null;
  mustChangePassword: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
