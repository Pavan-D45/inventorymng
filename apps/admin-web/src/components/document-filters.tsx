/** Employee and dates: the same filters above the allocation and return lists. */
import type { EmployeeDto, Paginated } from '@em/shared';
import type { ReactNode } from 'react';
import { useGet } from '../lib/queries';
import { SelectField, TextField } from './ui';

export interface DocumentFilter {
  employeeId: string;
  from: string;
  to: string;
}
export const noDocumentFilter: DocumentFilter = { employeeId: '', from: '', to: '' };

export function DocumentFilters({
  value,
  onChange,
  children,
}: {
  value: DocumentFilter;
  onChange: (part: Partial<DocumentFilter>) => void;
  /** Extra filters of one list. */
  children?: ReactNode;
}) {
  // Everybody, also people who left: their documents are still here.
  const employees = useGet<Paginated<EmployeeDto>>('/employees', { pageSize: 100 });
  return (
    <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-4">
      <SelectField
        label="Employee"
        value={value.employeeId}
        onChange={(e) => onChange({ employeeId: e.target.value })}
      >
        <option value="">All</option>
        {employees.data?.items.map((e) => (
          <option key={e.id} value={e.id}>
            {e.fullName} ({e.code})
          </option>
        ))}
      </SelectField>
      <TextField
        label="From"
        type="date"
        max={value.to || undefined}
        value={value.from}
        onChange={(e) => onChange({ from: e.target.value })}
      />
      <TextField
        label="To"
        type="date"
        min={value.from || undefined}
        value={value.to}
        onChange={(e) => onChange({ to: e.target.value })}
      />
      {children}
    </div>
  );
}
