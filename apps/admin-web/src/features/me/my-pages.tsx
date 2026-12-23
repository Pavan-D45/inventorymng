/** The employee's own pages (US-25). Everything here only reads. */
import type {
  AllocationSummaryDto,
  EmployeeProfileDto,
  HeldStockItemDto,
  MyAllocationDto,
  MyReturnDto,
  Paginated,
  ReturnSummaryDto,
} from '@em/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { LogoutEverywhere, PasswordForm } from '../../auth/password-page';
import { Empty, Loaded, PageHeader, Pager, Panel, Table } from '../../components/ui';
import { formatDate, formatNumber, plural } from '../../lib/format';
import { useGet, useList } from '../../lib/queries';
import { AllocationView } from '../allocations/allocation-page';
import { StatusTag } from '../allocations/allocations-page';
import { ReturnView } from '../returns/return-page';
import { ReturnsTable } from '../returns/returns-page';

export function MyStockPage() {
  const query = useGet<{ items: HeldStockItemDto[] }>('/me/stock');
  return (
    <>
      <PageHeader title="Stock I hold" />
      <Panel>
        <Loaded query={query}>
          {({ items }) =>
            items.length === 0 ? (
              <Empty>You hold no stock right now.</Empty>
            ) : (
              <Table
                caption="Stock I hold"
                rows={items}
                rowKey={(i) => i.productId}
                columns={[
                  { header: 'Product', cell: (i) => i.name },
                  {
                    header: 'Units',
                    right: true,
                    cell: (i) => (
                      <span className="text-lg font-semibold">{formatNumber(i.quantity)}</span>
                    ),
                  },
                ]}
                footer={
                  <tr>
                    <td className="px-4 py-3">{plural(items.length, 'product')}</td>
                    <td className="px-4 py-3 text-right">
                      {plural(
                        items.reduce((n, i) => n + i.quantity, 0),
                        'unit',
                      )}
                    </td>
                  </tr>
                }
              />
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}

export function MyAllocationsPage() {
  const [page, setPage] = useState(1);
  const query = useList<Paginated<AllocationSummaryDto>>('/me/allocations', { page });
  return (
    <>
      <PageHeader title="Stock I received" />
      <Panel>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>Nothing received yet.</Empty>
            ) : (
              <>
                <Table
                  caption="Stock I received, newest first"
                  rows={data.items}
                  rowKey={(a) => a.id}
                  columns={[
                    {
                      header: 'Date',
                      cell: (a) => (
                        <Link
                          to={`/allocations/${a.id}`}
                          className="font-medium whitespace-nowrap text-brand hover:underline"
                        >
                          {formatDate(a.allocationDate)}
                        </Link>
                      ),
                    },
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

export function MyReturnsPage() {
  const [page, setPage] = useState(1);
  const query = useList<Paginated<ReturnSummaryDto>>('/me/returns', { page });
  return (
    <>
      <PageHeader title="My returns" />
      <Panel>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>No returns yet.</Empty>
            ) : (
              <>
                <ReturnsTable rows={data.items} />
                <Pager {...data} onPage={setPage} />
              </>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}

export function MyAllocationPage() {
  const { id = '' } = useParams();
  const query = useGet<MyAllocationDto>(`/me/allocations/${id}`);
  return (
    <Loaded query={query}>
      {(a) => (
        <>
          <PageHeader title={a.number} />
          <AllocationView allocation={a} />
        </>
      )}
    </Loaded>
  );
}

export function MyReturnPage() {
  const { id = '' } = useParams();
  const query = useGet<MyReturnDto>(`/me/returns/${id}`);
  return (
    <Loaded query={query}>
      {(r) => (
        <>
          <PageHeader title={r.number} />
          <ReturnView value={r} />
        </>
      )}
    </Loaded>
  );
}

export function MyProfilePage() {
  const query = useGet<EmployeeProfileDto>('/me/profile');
  return (
    <>
      <PageHeader title="Me" />
      <Panel className="mb-8">
        <Loaded query={query}>
          {(me) => (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 p-4 text-sm">
              {[
                ['Name', me.fullName],
                ['Code', me.code],
                ['Login', me.login],
                ['Phone', me.phone],
                ['Email', me.email],
                ['Address', me.address],
                ['Joined', formatDate(me.joinedOn)],
              ].map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd>{value ?? 'Not recorded'}</dd>
                </div>
              ))}
            </dl>
          )}
        </Loaded>
      </Panel>
      <h2 className="mb-2 font-semibold">Change password</h2>
      <PasswordForm />
      <LogoutEverywhere />
    </>
  );
}
