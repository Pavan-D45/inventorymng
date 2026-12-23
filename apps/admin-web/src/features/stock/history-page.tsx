/** Every unit that ever moved. Read-only: the history cannot be edited (BR-03). */
import type { MovementDto, MovementTypeName, Paginated } from '@em/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Empty,
  Loaded,
  PageHeader,
  Pager,
  Panel,
  SelectField,
  Table,
  TextField,
} from '../../components/ui';
import { formatDateTime, formatNumber } from '../../lib/format';
import { useList } from '../../lib/queries';

const typeNames: Record<MovementTypeName, string> = {
  OPENING_STOCK: 'Opening stock',
  STOCK_RECEIVED: 'Received',
  EMPLOYEE_ALLOCATION: 'Allocated',
  EMPLOYEE_RETURN: 'Returned unsold',
  EMPLOYEE_SALE: 'Sold',
  STOCK_ADJUSTMENT: 'Correction',
};

function place(m: MovementDto, end: 'from' | 'to'): string {
  if (m[end] === 'SHOP') return 'Shop';
  if (m[end] === 'EMPLOYEE') return m.employee?.fullName ?? 'Employee';
  if (end === 'from') return 'Supplier';
  return m.type === 'EMPLOYEE_SALE' ? 'Customer' : 'Removed';
}

function Document({ m }: { m: MovementDto }) {
  const link = 'font-medium text-brand hover:underline';
  if (m.reference?.type === 'ALLOCATION') {
    return (
      <Link className={link} to={`/allocations/${m.reference.id}`}>
        {m.reference.number}
      </Link>
    );
  }
  if (m.reference?.type === 'RETURN') {
    return (
      <Link className={link} to={`/returns/${m.reference.id}`}>
        {m.reference.number}
      </Link>
    );
  }
  return <span className="text-muted">{m.notes ?? 'None'}</span>;
}

export function HistoryPage() {
  const [filters, setFilters] = useState({ type: '', from: '', to: '' });
  const [page, setPage] = useState(1);
  const query = useList<Paginated<MovementDto>>('/inventory/movements', { ...filters, page });
  const change = (part: Partial<typeof filters>) => {
    setFilters({ ...filters, ...part });
    setPage(1);
  };
  return (
    <>
      <PageHeader title="Stock history" />
      <Panel>
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-3">
          <SelectField
            label="Type"
            value={filters.type}
            onChange={(e) => change({ type: e.target.value })}
          >
            <option value="">All</option>
            {Object.entries(typeNames).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <TextField
            label="From"
            type="date"
            max={filters.to || undefined}
            value={filters.from}
            onChange={(e) => change({ from: e.target.value })}
          />
          <TextField
            label="To"
            type="date"
            min={filters.from || undefined}
            value={filters.to}
            onChange={(e) => change({ to: e.target.value })}
          />
        </div>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>No stock movements here yet.</Empty>
            ) : (
              <>
                <Table
                  caption="Stock movements, newest first"
                  rows={data.items}
                  rowKey={(m) => m.id}
                  columns={[
                    {
                      header: 'When',
                      cell: (m) => (
                        <span className="whitespace-nowrap">{formatDateTime(m.createdAt)}</span>
                      ),
                    },
                    { header: 'What', cell: (m) => typeNames[m.type] },
                    { header: 'Product', cell: (m) => m.product.name },
                    { header: 'Units', right: true, cell: (m) => formatNumber(m.quantity) },
                    { header: 'From', cell: (m) => place(m, 'from') },
                    { header: 'To', cell: (m) => place(m, 'to') },
                    { header: 'Document or note', cell: (m) => <Document m={m} /> },
                  ]}
                />
                <Pager {...data} onPage={setPage} />
              </>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}
