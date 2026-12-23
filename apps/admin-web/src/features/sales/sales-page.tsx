/** Money received (US-28): totals per method and employee, then every sale. */
import type { Paginated, SaleDto, SalesSummaryDto } from '@em/shared';
import { useState } from 'react';
import { DocumentFilters, noDocumentFilter } from '../../components/document-filters';
import { Empty, Loaded, PageHeader, Pager, Panel, SelectField, Table } from '../../components/ui';
import { formatDateTime, formatMoney, formatNumber, todayInIndia } from '../../lib/format';
import { useList } from '../../lib/queries';
import { methodNames, methods, Received, SaleState } from './sale-parts';

export function SalesPage() {
  const [filters, setFilters] = useState(() => {
    const today = todayInIndia();
    return { ...noDocumentFilter, from: today, to: today };
  });
  const [paymentMethod, setPaymentMethod] = useState('');
  const [page, setPage] = useState(1);
  const summary = useList<SalesSummaryDto>('/sales/summary', { ...filters });
  const sales = useList<Paginated<SaleDto>>('/sales', { ...filters, paymentMethod, page });
  return (
    <>
      <PageHeader title="Sales" />
      <Panel className="mb-6">
        <DocumentFilters
          value={filters}
          onChange={(part) => {
            setFilters({ ...filters, ...part });
            setPage(1);
          }}
        />
        <Loaded query={summary}>
          {(s) => (
            <div className="space-y-4 p-4">
              <Received title="Amount received" total={s.total} byMethod={s.byMethod} />
              {s.byEmployee.length > 0 && (
                <Table
                  caption="Amount received per employee"
                  rows={s.byEmployee}
                  rowKey={(r) => r.employee.id}
                  columns={[
                    { header: 'Employee', cell: (r) => r.employee.fullName },
                    { header: 'Units', right: true, cell: (r) => formatNumber(r.units) },
                    ...methods.map((m) => ({
                      header: methodNames[m],
                      right: true,
                      cell: (r: SalesSummaryDto['byEmployee'][number]) =>
                        formatMoney(r.byMethod[m]),
                    })),
                    {
                      header: 'Total',
                      right: true,
                      cell: (r) => <strong>{formatMoney(r.total)}</strong>,
                    },
                  ]}
                />
              )}
              <p className="text-sm text-muted">
                This is what employees entered. The app cannot check that the money arrived.
              </p>
            </div>
          )}
        </Loaded>
      </Panel>
      <h2 className="mb-2 font-semibold">Every sale</h2>
      <Panel>
        <div className="grid border-b border-line p-4 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField
            label="Payment method"
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All</option>
            {methods.map((m) => (
              <option key={m} value={m}>
                {methodNames[m]}
              </option>
            ))}
          </SelectField>
        </div>
        <Loaded query={sales}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>No sales match these filters.</Empty>
            ) : (
              <>
                <Table
                  caption="Sales, newest first"
                  rows={data.items}
                  rowKey={(s) => s.id}
                  columns={[
                    {
                      header: 'When',
                      cell: (s) => (
                        <span className="whitespace-nowrap">{formatDateTime(s.createdAt)}</span>
                      ),
                    },
                    { header: 'Employee', cell: (s) => s.employee.fullName },
                    { header: 'Product', cell: (s) => s.product.name },
                    { header: 'Units', right: true, cell: (s) => formatNumber(s.quantity) },
                    {
                      header: 'Amount',
                      right: true,
                      cell: (s) => (
                        <span className={s.cancelledAt ? 'text-muted line-through' : ''}>
                          {formatMoney(s.amount)}
                        </span>
                      ),
                    },
                    { header: 'Paid by', cell: (s) => methodNames[s.paymentMethod] },
                    { header: 'Status', cell: (s) => <SaleState sale={s} /> },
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
