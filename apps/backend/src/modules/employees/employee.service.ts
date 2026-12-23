/**
 * Employee rules (US-10 to US-14):
 *  - readable ID from the safe counter; phone and email unique
 *  - an employee holding stock cannot be deactivated (BR-07)
 *  - deactivating ends their sessions at once
 *  - the admin creates the login and resets passwords; the employee must
 *    change a temporary password before doing anything else
 *
 * Whether someone may sign in is COMPUTED at login (user active AND employee
 * ACTIVE), never copied between tables, so the two can never disagree.
 */
import type {
  EmployeeDto,
  EmployeeLoginDto,
  EmployeeProfileDto,
  HeldStockItemDto,
  Paginated,
} from '@em/shared';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { formatCode, nextNumber } from '../../lib/counters.js';
import { isUniqueViolation } from '../../lib/db-errors.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { escapeLike } from '../../lib/validation.js';
import { hashPassword } from '../auth/password.js';
import { openSoldUnits } from '../sales/sale.service.js';
import type {
  CreateEmployeeBody,
  CreateLoginBody,
  ListEmployeesQuery,
  ResetPasswordBody,
  UpdateEmployeeBody,
} from './employee.schema.js';

type Tx = Prisma.TransactionClient;

const include = {
  user: { select: { login: true, mustChangePassword: true, lastLoginAt: true } },
} as const;
type Row = Prisma.EmployeeGetPayload<{ include: typeof include }>;

function toDto(e: Row, unitsHeld: number): EmployeeDto {
  return {
    id: e.id,
    code: e.code,
    fullName: e.fullName,
    phone: e.phone,
    email: e.email,
    address: e.address,
    joinedOn: e.joinedOn.toISOString().slice(0, 10),
    status: e.status,
    hasLogin: e.user !== null,
    login: e.user?.login ?? null,
    unitsHeld,
  };
}

/** Units each of the given employees holds now, from the balances table. */
async function unitsHeldBy(db: Tx | typeof prisma, ids: string[]): Promise<Map<string, number>> {
  const rows = await db.inventoryBalance.groupBy({
    by: ['employeeId'],
    where: { employeeId: { in: ids }, location: 'EMPLOYEE' },
    _sum: { quantity: true },
  });
  return new Map(rows.flatMap((r) => (r.employeeId ? [[r.employeeId, r._sum.quantity ?? 0]] : [])));
}

async function mustFind(db: Tx | typeof prisma, id: string): Promise<Row> {
  const e = await db.employee.findUnique({ where: { id }, include });
  if (!e) throw notFound('Employee not found');
  return e;
}

/** Friendly duplicate messages; the database's unique indexes remain the guarantee. */
async function assertPhoneAndEmailFree(
  tx: Tx,
  fields: { phone?: string; email?: string | null },
  exceptId?: string,
) {
  const notSelf = exceptId ? { id: { not: exceptId } } : {};
  if (fields.phone !== undefined) {
    const taken = await tx.employee.findFirst({ where: { phone: fields.phone, ...notSelf } });
    if (taken) throw conflict('DUPLICATE', 'Another employee already has this phone number');
  }
  if (fields.email) {
    const taken = await tx.employee.findFirst({ where: { email: fields.email, ...notSelf } });
    if (taken) throw conflict('DUPLICATE', 'Another employee already has this email address');
  }
}

const duplicateFallback = () =>
  conflict('DUPLICATE', 'An employee with this phone number or email already exists');

// ---------------------------------------------------------------- list / get

const SORT = { name: 'fullName', code: 'code', joinedOn: 'joinedOn' } as const;

export async function listEmployees(q: ListEmployeesQuery): Promise<Paginated<EmployeeDto>> {
  // Prisma does not escape LIKE wildcards in `contains`, so a typed "%" would
  // match everything. We escape them: a search is plain text.
  const text = q.q ? escapeLike(q.q) : undefined;
  const where: Prisma.EmployeeWhereInput = {
    ...(q.status && { status: q.status }),
    ...(text && {
      OR: [
        { fullName: { contains: text, mode: 'insensitive' } },
        { code: { contains: text, mode: 'insensitive' } },
        { phone: { contains: text } },
      ],
    }),
  };
  const [rows, total] = await Promise.all([
    prisma.employee.findMany({
      where,
      include,
      orderBy: [{ [SORT[q.sort]]: q.order }, { id: 'asc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.employee.count({ where }),
  ]);
  const held = await unitsHeldBy(
    prisma,
    rows.map((r) => r.id),
  );
  return {
    items: rows.map((r) => toDto(r, held.get(r.id) ?? 0)),
    page: q.page,
    pageSize: q.pageSize,
    total,
  };
}

export async function getEmployee(id: string): Promise<EmployeeProfileDto> {
  const e = await mustFind(prisma, id);
  const held = await unitsHeldBy(prisma, [id]);
  const value = await prisma.$queryRaw<{ value: string }[]>`
    SELECT COALESCE(SUM(b.quantity * p.price), 0)::numeric(14,2)::text AS value
      FROM inventory_balances b JOIN products p ON p.id = b.product_id
     WHERE b.employee_id = ${id}::uuid AND b.location = 'EMPLOYEE'`;
  return {
    ...toDto(e, held.get(id) ?? 0),
    valueHeld: value[0]?.value ?? '0.00',
    loginInfo: e.user
      ? {
          mustChangePassword: e.user.mustChangePassword,
          lastLoginAt: e.user.lastLoginAt?.toISOString() ?? null,
        }
      : null,
  };
}

export async function getHeldStock(id: string): Promise<{ items: HeldStockItemDto[] }> {
  await mustFind(prisma, id);
  const [rows, sold] = await Promise.all([
    prisma.inventoryBalance.findMany({
      where: { employeeId: id, location: 'EMPLOYEE', quantity: { gt: 0 } },
      include: { product: { select: { name: true, price: true } } },
      orderBy: { product: { name: 'asc' } },
    }),
    openSoldUnits(prisma, id),
  ]);
  return {
    items: rows.map((b) => ({
      productId: b.productId,
      name: b.product.name,
      price: b.product.price.toFixed(2),
      quantity: b.quantity,
      value: b.product.price.mul(b.quantity).toFixed(2),
      enteredSold: sold.get(b.productId) ?? 0,
    })),
  };
}

// ---------------------------------------------------------------- create / update

export async function createEmployee(body: CreateEmployeeBody): Promise<EmployeeDto> {
  try {
    const created = await prisma.$transaction(async (tx) => {
      await assertPhoneAndEmailFree(tx, { phone: body.phone, email: body.email });
      // Taken last, inside the transaction: if anything above or below fails,
      // the number is released with the rollback.
      const code = formatCode('EMP', await nextNumber(tx, 'EMP'), 4);
      return tx.employee.create({
        data: {
          code,
          fullName: body.fullName,
          phone: body.phone,
          joinedOn: body.joinedOn,
          email: body.email ?? null,
          address: body.address ?? null,
        },
        include,
      });
    });
    return toDto(created, 0);
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicateFallback();
    throw err;
  }
}

export async function updateEmployee(id: string, body: UpdateEmployeeBody): Promise<EmployeeDto> {
  try {
    return await prisma.$transaction(async (tx) => {
      // Lock the employee so stock cannot be handed over while we decide.
      // (The allocation service locks the same row first, in Stage 10.)
      const locked = await tx.$queryRaw<{ status: string; user_id: string | null }[]>`
        SELECT status::text AS status, user_id FROM employees WHERE id = ${id}::uuid FOR UPDATE`;
      const current = locked[0];
      if (!current) throw notFound('Employee not found');

      await assertPhoneAndEmailFree(tx, { phone: body.phone, email: body.email }, id);

      const deactivating = body.status === 'INACTIVE' && current.status !== 'INACTIVE';
      if (deactivating) {
        const unitsHeld = (await unitsHeldBy(tx, [id])).get(id) ?? 0;
        if (unitsHeld > 0) {
          throw unprocessable(
            'EMPLOYEE_HOLDS_STOCK',
            `This employee still holds ${unitsHeld} unit${unitsHeld === 1 ? '' : 's'}. Record their return first.`,
            { unitsHeld },
          );
        }
        // End their sessions immediately (the login check also blocks them).
        if (current.user_id) {
          await tx.user.update({
            where: { id: current.user_id },
            data: { tokenVersion: { increment: 1 } },
          });
        }
      }

      const updated = await tx.employee.update({
        where: { id },
        data: {
          ...(body.fullName !== undefined && { fullName: body.fullName }),
          ...(body.phone !== undefined && { phone: body.phone }),
          ...(body.joinedOn !== undefined && { joinedOn: body.joinedOn }),
          ...(body.email !== undefined && { email: body.email }),
          ...(body.address !== undefined && { address: body.address }),
          ...(body.status !== undefined && { status: body.status }),
        },
        include,
      });
      return toDto(updated, (await unitsHeldBy(tx, [id])).get(id) ?? 0);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicateFallback();
    throw err;
  }
}

// ---------------------------------------------------------------- login / password

export async function createLogin(id: string, body: CreateLoginBody): Promise<EmployeeLoginDto> {
  // Hashing is deliberately slow, so do it before taking any database lock.
  const passwordHash = await hashPassword(body.temporaryPassword);
  try {
    return await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ status: string; user_id: string | null }[]>`
        SELECT status::text AS status, user_id FROM employees WHERE id = ${id}::uuid FOR UPDATE`;
      const employee = locked[0];
      if (!employee) throw notFound('Employee not found');
      if (employee.user_id) {
        throw conflict(
          'LOGIN_EXISTS',
          'This employee already has a login. Reset the password instead.',
        );
      }
      if (employee.status !== 'ACTIVE') {
        throw unprocessable('EMPLOYEE_INACTIVE', 'Reactivate the employee before creating a login');
      }

      const user = await tx.user.create({
        data: { login: body.login, passwordHash, role: 'EMPLOYEE', mustChangePassword: true },
      });
      await tx.employee.update({ where: { id }, data: { userId: user.id } });
      return { id: user.id, login: user.login, role: 'EMPLOYEE', mustChangePassword: true };
    });
  } catch (err) {
    if (isUniqueViolation(err))
      throw conflict('DUPLICATE', `The login "${body.login}" is already taken`);
    throw err;
  }
}

export async function resetPassword(id: string, body: ResetPasswordBody): Promise<void> {
  const employee = await prisma.employee.findUnique({ where: { id }, select: { userId: true } });
  if (!employee) throw notFound('Employee not found');
  if (!employee.userId) {
    throw unprocessable(
      'EMPLOYEE_HAS_NO_LOGIN',
      'This employee has no login yet. Create one first.',
    );
  }
  await prisma.user.update({
    where: { id: employee.userId },
    data: {
      passwordHash: await hashPassword(body.temporaryPassword),
      mustChangePassword: true,
      // Ends every existing session (NFR-04), and a reset also clears a lockout.
      tokenVersion: { increment: 1 },
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
}
