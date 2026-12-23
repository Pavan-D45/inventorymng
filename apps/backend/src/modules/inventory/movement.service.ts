/** Stock history (US-18): read-only. There is deliberately no way to change it. */
import type { MovementDto, Paginated } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { istDayEnd, istDayStart } from '../../lib/time.js';
import type { MovementsQuery } from './inventory.schema.js';

export async function listMovements(q: MovementsQuery): Promise<Paginated<MovementDto>> {
  const where: Prisma.StockMovementWhereInput = {
    ...(q.productId && { productId: q.productId }),
    ...(q.employeeId && { employeeId: q.employeeId }),
    ...(q.type && { movementType: q.type }),
    // Dates are Indian calendar days, both ends included.
    ...((q.from || q.to) && {
      createdAt: {
        ...(q.from && { gte: istDayStart(q.from) }),
        ...(q.to && { lte: istDayEnd(q.to) }),
      },
    }),
  };

  const orderBy = [{ createdAt: q.order }, { id: q.order }];

  // First only which rows are on this page: the index answers that without
  // reading the rows before it, which matters after years of history (NFR-12).
  const [page, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      select: { id: true },
      orderBy,
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.stockMovement.count({ where }),
  ]);
  // History never changes, so these rows are still the same.
  const rows = await prisma.stockMovement.findMany({
    where: { id: { in: page.map((m) => m.id) } },
    include: {
      product: { select: { id: true, name: true } },
      employee: { select: { id: true, code: true, fullName: true } },
      createdBy: { select: { id: true, login: true } },
      allocation: { select: { number: true } },
      stockReturn: { select: { number: true } },
    },
    orderBy,
  });

  const items: MovementDto[] = rows.map((m) => ({
    id: m.id,
    createdAt: m.createdAt.toISOString(),
    type: m.movementType,
    quantity: m.quantity,
    from: m.sourceLocation,
    to: m.destinationLocation,
    product: m.product,
    employee: m.employee,
    reference: m.allocationId
      ? { type: 'ALLOCATION', id: m.allocationId, number: m.allocation?.number ?? null }
      : m.returnId
        ? { type: 'RETURN', id: m.returnId, number: m.stockReturn?.number ?? null }
        : m.batchId
          ? { type: 'BATCH', id: m.batchId, number: null }
          : null,
    notes: m.notes,
    createdBy: m.createdBy,
  }));

  return { items, page: q.page, pageSize: q.pageSize, total };
}
