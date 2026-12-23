import type { AllocationSummaryDto, Paginated } from '@em/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { DocumentFilters, noDocumentFilter } from '../../components/document-filters';
import {
  buttonClass,
  Empty,
  Loaded,
  PageHeader,
  Pager,
  Panel,
  SelectField,
  Table,
  Tag,
} from '../../components/ui';
import { formatDate, formatNumber } from '../../lib/format';
import { useList } from '../../lib/queries';

export const StatusTag = ({ status }: { status: AllocationSummaryDto['status'] }) =>
  status === 'CANCELLED' ? <Tag tone="bad">Cancelled</Tag> : <Tag tone="good">Given</Tag>;

export function AllocationsPage() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ ...noDocumentFilter, status: '' });
  const change = (part: Partial<typeof filters>) => {
    setFilters({ ...filters, ...part });
    setPage(1);
  };
  const filtered = Object.values(filters).some(Boolean);
  const query = useList<Paginated<AllocationSummaryDto>>('/allocations', { ...filters, page });
  return (
    <>
      <PageHeader title="Allocations">
        <Link to="/allocations/new" className={buttonClass()}>
          Allocate stock
        </Link>
      </PageHeader>
      <Panel>
        <DocumentFilters value={filters} onChange={change}>
          <SelectField
            label="Status"
            value={filters.status}
            onChange={(e) => change({ status: e.target.value })}
          >
            <option value="">All</option>
            <option value="COMPLETED">Given</option>
            <option value="CANCELLED">Cancelled</option>
          </SelectField>
        </DocumentFilters>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>
                {filtered
                  ? 'No allocations match these filters.'
                  : 'Nothing allocated yet. Allocate stock to start the day.'}
              </Empty>
            ) : (
              <>
                <AllocationsTable rows={data.items} showEmployee />
                <Pager {...data} onPage={setPage} />
              </>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}

export function AllocationsTable({
  rows,
  showEmployee = false,
}: {
  rows: AllocationSummaryDto[];
  showEmployee?: boolean;
}) {
  return (
    <Table
      caption="Allocations, newest first"
      rows={rows}
      rowKey={(a) => a.id}
      columns={[
        {
          header: 'Number',
          cell: (a) => (
            <Link
              to={`/allocations/${a.id}`}
              className="font-medium whitespace-nowrap text-brand hover:underline"
            >
              {a.number}
            </Link>
          ),
        },
        {
          header: 'Date',
          cell: (a) => <span className="whitespace-nowrap">{formatDate(a.allocationDate)}</span>,
        },
        ...(showEmployee
          ? [{ header: 'Employee', cell: (a: AllocationSummaryDto) => a.employee.fullName }]
          : []),
        { header: 'Products', right: true, cell: (a) => formatNumber(a.productCount) },
        { header: 'Units', right: true, cell: (a) => formatNumber(a.totalUnits) },
        { header: 'Status', cell: (a) => <StatusTag status={a.status} /> },
      ]}
    />
  );
}
