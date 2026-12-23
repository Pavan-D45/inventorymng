import type { EmployeeDto, Paginated, ReturnSummaryDto } from '@em/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { DocumentFilters, noDocumentFilter } from '../../components/document-filters';
import { buttonClass, Empty, Loaded, PageHeader, Pager, Panel, Table } from '../../components/ui';
import { formatDate, formatMoney, formatNumber, plural } from '../../lib/format';
import { useGet, useList } from '../../lib/queries';

export function ReturnsPage() {
  const [page, setPage] = useState(1);
  const employees = useGet<Paginated<EmployeeDto>>('/employees', {
    status: 'ACTIVE',
    pageSize: 100,
  });
  const [filters, setFilters] = useState(noDocumentFilter);
  const filtered = Object.values(filters).some(Boolean);
  const query = useList<Paginated<ReturnSummaryDto>>('/returns', { ...filters, page });
  return (
    <>
      <PageHeader title="Daily returns" />
      <h2 className="mb-2 font-semibold">Out with stock now</h2>
      <Panel className="mb-8">
        <Loaded query={employees}>
          {(data) => {
            const out = data.items.filter((e) => e.unitsHeld > 0);
            if (out.length === 0) return <Empty>Everyone has returned their stock.</Empty>;
            return (
              <ul>
                {out.map((e) => (
                  <li
                    key={e.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-0"
                  >
                    <span>
                      <span className="font-medium">{e.fullName}</span>{' '}
                      <span className="text-sm text-muted">
                        {e.code}, holds {plural(e.unitsHeld, 'unit')}
                      </span>
                    </span>
                    <Link
                      to={`/returns/new/${e.id}`}
                      className={buttonClass()}
                      aria-label={`Record return of ${e.fullName}`}
                    >
                      Record return
                    </Link>
                  </li>
                ))}
              </ul>
            );
          }}
        </Loaded>
      </Panel>
      <h2 className="mb-2 font-semibold">Saved returns</h2>
      <Panel>
        <DocumentFilters
          value={filters}
          onChange={(part) => {
            setFilters({ ...filters, ...part });
            setPage(1);
          }}
        />
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>
                {filtered ? 'No returns match these filters.' : 'No returns saved yet.'}
              </Empty>
            ) : (
              <>
                <ReturnsTable rows={data.items} showEmployee />
                <Pager {...data} onPage={setPage} />
              </>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}

export function ReturnsTable({
  rows,
  showEmployee = false,
}: {
  rows: ReturnSummaryDto[];
  showEmployee?: boolean;
}) {
  return (
    <Table
      caption="Returns, newest first"
      rows={rows}
      rowKey={(r) => r.id}
      columns={[
        {
          header: 'Number',
          cell: (r) => (
            <Link
              to={`/returns/${r.id}`}
              className="font-medium whitespace-nowrap text-brand hover:underline"
            >
              {r.number}
            </Link>
          ),
        },
        {
          header: 'Date',
          cell: (r) => <span className="whitespace-nowrap">{formatDate(r.returnDate)}</span>,
        },
        ...(showEmployee
          ? [
              { header: 'Employee', cell: (r: ReturnSummaryDto) => r.employee.fullName },
              {
                header: 'Held',
                right: true,
                cell: (r: ReturnSummaryDto) => formatNumber(r.totalHeldUnits),
              },
            ]
          : []),
        { header: 'Unsold', right: true, cell: (r) => formatNumber(r.totalUnsoldUnits) },
        { header: 'Sold', right: true, cell: (r) => formatNumber(r.totalSoldUnits) },
        ...(showEmployee
          ? [
              {
                header: 'Value sold',
                right: true,
                cell: (r: ReturnSummaryDto) => formatMoney(r.totalSoldValue),
              },
              {
                header: 'Received',
                right: true,
                cell: (r: ReturnSummaryDto) => formatMoney(r.totalReceived),
              },
            ]
          : []),
      ]}
    />
  );
}
