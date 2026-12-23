import type { AllocationSummaryDto, Paginated } from '@em/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  buttonClass,
  Empty,
  Loaded,
  PageHeader,
  Pager,
  Panel,
  Table,
  Tag,
} from '../../components/ui';
import { formatDate, formatNumber } from '../../lib/format';
import { useList } from '../../lib/queries';

export const StatusTag = ({ status }: { status: AllocationSummaryDto['status'] }) =>
  status === 'CANCELLED' ? <Tag tone="bad">Cancelled</Tag> : <Tag tone="good">Given</Tag>;

export function AllocationsPage() {
  const [page, setPage] = useState(1);
  const query = useList<Paginated<AllocationSummaryDto>>('/allocations', { page });
  return (
    <>
      <PageHeader title="Allocations">
        <Link to="/allocations/new" className={buttonClass()}>
          Allocate stock
        </Link>
      </PageHeader>
      <Panel>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>Nothing allocated yet. Allocate stock to start the day.</Empty>
            ) : (
              <>
                <Table
                  caption="Allocations, newest first"
                  rows={data.items}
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
                      cell: (a) => (
                        <span className="whitespace-nowrap">{formatDate(a.allocationDate)}</span>
                      ),
                    },
                    { header: 'Employee', cell: (a) => a.employee.fullName },
                    { header: 'Products', right: true, cell: (a) => formatNumber(a.productCount) },
                    { header: 'Units', right: true, cell: (a) => formatNumber(a.totalUnits) },
                    { header: 'Status', cell: (a) => <StatusTag status={a.status} /> },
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
