/** Every unit that ever moved. Read-only: the history cannot be edited (BR-03). */
import type { MovementDto, MovementTypeName, Paginated, ProductDto } from '@em/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { DocumentFilters, noDocumentFilter } from '../../components/document-filters';
import { ProductPicker } from '../../components/product-picker';
import {
  Button,
  Empty,
  Loaded,
  PageHeader,
  Pager,
  Panel,
  SelectField,
  Table,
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
  if (m.type === 'STOCK_ADJUSTMENT') return end === 'from' ? 'Added' : 'Removed';
  return end === 'from' ? 'Supplier' : 'Customer';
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

export function MovementsTable({ rows }: { rows: MovementDto[] }) {
  return (
    <Table
      caption="Stock movements, newest first"
      rows={rows}
      rowKey={(m) => m.id}
      columns={[
        {
          header: 'When',
          cell: (m) => <span className="whitespace-nowrap">{formatDateTime(m.createdAt)}</span>,
        },
        { header: 'What', cell: (m) => typeNames[m.type] },
        { header: 'Product', cell: (m) => m.product.name },
        { header: 'Units', right: true, cell: (m) => formatNumber(m.quantity) },
        { header: 'From', cell: (m) => place(m, 'from') },
        { header: 'To', cell: (m) => place(m, 'to') },
        { header: 'Document or note', cell: (m) => <Document m={m} /> },
        { header: 'Recorded by', cell: (m) => m.createdBy.login },
      ]}
    />
  );
}

export function HistoryPage() {
  const [filters, setFilters] = useState({ ...noDocumentFilter, type: '' });
  const [product, setProduct] = useState<ProductDto | null>(null);
  const [page, setPage] = useState(1);
  const query = useList<Paginated<MovementDto>>('/inventory/movements', {
    ...filters,
    productId: product?.id,
    page,
  });
  const choose = (p: ProductDto | null) => {
    setProduct(p);
    setPage(1);
  };
  const filtered = product !== null || Object.values(filters).some(Boolean);
  const change = (part: Partial<typeof filters>) => {
    setFilters({ ...filters, ...part });
    setPage(1);
  };
  return (
    <>
      <PageHeader title="Stock history" />
      <Panel>
        <div className="border-b border-line p-4">
          {product ? (
            <p className="flex items-center gap-3 text-sm">
              <span>
                Only <strong>{product.name}</strong>
              </span>
              <Button look="quiet" onClick={() => choose(null)}>
                Show all products
              </Button>
            </p>
          ) : (
            <ProductPicker label="Only one product" chosen={[]} onPick={choose} />
          )}
        </div>
        <DocumentFilters value={filters} onChange={change}>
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
        </DocumentFilters>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>
                {filtered ? 'No movements match these filters.' : 'No stock movements here yet.'}
              </Empty>
            ) : (
              <>
                <MovementsTable rows={data.items} />
                <Pager {...data} onPage={setPage} />
              </>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}
