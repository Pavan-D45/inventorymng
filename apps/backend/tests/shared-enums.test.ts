/**
 * The web and mobile apps read enum values from @em/shared; the database uses
 * the Prisma enums. This test fails if someone changes one and not the other.
 */
import { describe, expect, it } from 'vitest';
import * as shared from '@em/shared';
import * as db from '../src/generated/prisma/enums.js';

const names = [
  'Role',
  'EmployeeStatus',
  'ProductStatus',
  'LocationType',
  'MovementType',
  'AllocationStatus',
  'PaymentMethod',
] as const;

describe('@em/shared enums match the Prisma schema', () => {
  it.each(names)('%s', (name) => {
    const sharedValues = Object.values(shared[name]).sort();
    const dbValues = Object.values(db[name]).sort();
    expect(sharedValues).toEqual(dbValues);
  });
});
