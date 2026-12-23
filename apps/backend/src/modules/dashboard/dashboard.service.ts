/** Today's picture for the admin (US-24). Reads only; every rule lives in the module that owns it. */
import type { DashboardDto, ProductDto } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import { todayInIndia } from '../../lib/time.js';
import { findNotReturned } from '../allocations/allocation.service.js';
import type { AuthContext } from '../auth/auth.types.js';
import { movementsQuery } from '../inventory/inventory.schema.js';
import { listMovements } from '../inventory/movement.service.js';
import { listProductsQuery } from '../products/product.schema.js';
import { listProducts } from '../products/product.service.js';

const SHOWN = 10;

export async function getDashboard(auth: AuthContext): Promise<DashboardDto> {
  const [activeProducts, activeEmployees, units, notReturned, low, recent] = await Promise.all([
    prisma.product.count({ where: { status: 'ACTIVE' } }),
    prisma.employee.count({ where: { status: 'ACTIVE' } }),
    prisma.inventoryBalance.groupBy({ by: ['location'], _sum: { quantity: true } }),
    findNotReturned(prisma),
    listProducts(
      auth,
      listProductsQuery.parse({ status: 'ACTIVE', lowStock: 'true', pageSize: SHOWN }),
    ),
    listMovements(movementsQuery.parse({ pageSize: SHOWN })),
  ]);
  const unitsIn = (place: string) => units.find((u) => u.location === place)?._sum.quantity ?? 0;
  return {
    date: todayInIndia(),
    activeProducts,
    shopUnits: unitsIn('SHOP'),
    activeEmployees,
    employeeUnits: unitsIn('EMPLOYEE'),
    notReturned,
    // Only admins reach this, and for them the list holds the full product.
    lowStock: { total: low.total, items: low.items as ProductDto[] },
    recentMovements: recent.items,
  };
}
