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

  const [rows, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      include: {
        product: { select: { id: true, name: true } },
        employee: { select: { id: true, code: true, fullName: true } },
        createdBy: { select: { id: true, login: true } },
        allocation: { select: { number: true } },
        stockReturn: { select: { number: true } },
      },
      orderBy: [{ createdAt: q.order }, { id: q.order }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.stockMovement.count({ where }),
  ]);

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
