/**
 * The ledger audit: proves the central invariant of the whole system
 * (docs/stage-02-design.md section 2.1):
 *
 *   for every product and place,
 *   balance = sum of movements INTO the place - sum of movements OUT of it
 *
 * Returns the rows where the stored balance and the movements disagree.
 * An empty list means the books are right. Any later test that changes stock
 * can end with `expect(await auditLedger()).toEqual([])`.
 *
 * "Outside" (EXTERNAL) has no balance, so it is ignored.
 */
import { prisma } from '../../src/config/prisma.js';

export interface LedgerMismatch {
  productId: string;
  location: string;
  employeeId: string | null;
  expected: number;
  actual: number;
}

export async function auditLedger(): Promise<LedgerMismatch[]> {
  const rows = await prisma.$queryRaw<
    {
      product_id: string;
      location: string;
      employee_id: string | null;
      expected: number;
      actual: number;
    }[]
  >`
    WITH deltas AS (
      -- Units arriving in a place count +, units leaving count -.
      SELECT product_id, destination_location AS location,
             CASE WHEN destination_location = 'EMPLOYEE' THEN employee_id END AS employee_id,
             quantity AS delta
        FROM stock_movements
      UNION ALL
      SELECT product_id, source_location,
             CASE WHEN source_location = 'EMPLOYEE' THEN employee_id END,
             -quantity
        FROM stock_movements
    ),
    expected AS (
      SELECT product_id, location, employee_id, SUM(delta)::int AS quantity
        FROM deltas
       WHERE location <> 'EXTERNAL'
       GROUP BY product_id, location, employee_id
    )
    SELECT COALESCE(e.product_id, b.product_id)     AS product_id,
           COALESCE(e.location, b.location)::text   AS location,
           COALESCE(e.employee_id, b.employee_id)   AS employee_id,
           COALESCE(e.quantity, 0)::int             AS expected,
           COALESCE(b.quantity, 0)::int             AS actual
      FROM expected e
      FULL JOIN inventory_balances b
        ON b.product_id = e.product_id
       AND b.location = e.location
       AND b.employee_id IS NOT DISTINCT FROM e.employee_id
     WHERE COALESCE(e.quantity, 0) <> COALESCE(b.quantity, 0)
     ORDER BY 1, 2, 3`;

  return rows.map((r) => ({
    productId: r.product_id,
    location: r.location,
    employeeId: r.employee_id,
    expected: r.expected,
    actual: r.actual,
  }));
}
