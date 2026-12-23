/** Today's picture (US-24): what needs doing first, then the numbers behind it. */
import type { DashboardDto } from '@em/shared';
import { Link } from 'react-router';
import { buttonClass, Empty, Loaded, PageHeader, Panel, Table } from '../../components/ui';
import { formatDate, formatMoney, formatNumber, plural } from '../../lib/format';
import { useGet } from '../../lib/queries';
import { Received } from '../sales/sale-parts';
import { MovementsTable } from '../stock/history-page';

export function DashboardPage() {
  const query = useGet<DashboardDto>('/dashboard');
  return (
    <Loaded query={query}>
      {(d) => (
        <>
          <PageHeader title="Dashboard">
            <p className="self-center text-sm text-muted">Today: {formatDate(d.date)}</p>
          </PageHeader>
          <div className="mb-3">
            <Received title="Amount received today" {...d.received} />
            <Link
              to="/sales"
              className="mt-2 inline-block text-sm font-medium text-brand hover:underline"
            >
              See sales
            </Link>
          </div>
          <dl className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Figure name="Active products" value={d.activeProducts} to="/products" />
            <Figure name="Units in the shop" value={d.shopUnits} to="/products" />
            <Figure name="Active employees" value={d.activeEmployees} to="/employees" />
            <Figure name="Units with staff" value={d.employeeUnits} to="/returns" />
          </dl>
          {d.salesGaps.length > 0 && <SalesGaps rows={d.salesGaps} />}
          <div className="mb-8 grid items-start gap-8 lg:grid-cols-2">
            <NotReturned rows={d.notReturned} />
            <LowStock {...d.lowStock} />
          </div>
          <SectionTitle title="Last stock movements" to="/history" link="Stock history" />
          <Panel>
            {d.recentMovements.length === 0 ? (
              <Empty>Nothing has moved yet. Add products, then receive stock.</Empty>
            ) : (
              <MovementsTable rows={d.recentMovements} />
            )}
          </Panel>
        </>
      )}
    </Loaded>
  );
}

const Figure = ({ name, value, to }: { name: string; value: number; to: string }) => (
  <div className="relative rounded-lg border border-line bg-white p-4 hover:border-brand">
    <dt className="text-sm text-muted">
      <Link to={to} className="after:absolute after:inset-0">
        {name}
      </Link>
    </dt>
    <dd className="mt-1 text-2xl font-semibold tabular-nums">{formatNumber(value)}</dd>
  </div>
);

const SectionTitle = ({ title, to, link }: { title: string; to?: string; link?: string }) => (
  <div className="mb-2 flex items-baseline justify-between gap-4">
    <h2 className="font-semibold">{title}</h2>
    {to && (
      <Link to={to} className="text-sm font-medium text-brand hover:underline">
        {link}
      </Link>
    )}
  </div>
);

const NotReturned = ({ rows }: { rows: DashboardDto['notReturned'] }) => (
  <div className="min-w-0">
    <SectionTitle title="Not returned from an earlier day" />
    <Panel>
      {rows.length === 0 ? (
        <Empty>Everyone has returned their earlier stock.</Empty>
      ) : (
        <ul>
          {rows.map(({ employee, unitsHeld, since }) => (
            <li
              key={employee.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-0"
            >
              <span>
                <Link
                  to={`/employees/${employee.id}`}
                  className="font-medium text-brand hover:underline"
                >
                  {employee.fullName}
                </Link>
                <span className="block text-sm text-muted">
                  {plural(unitsHeld, 'unit')} since {formatDate(since)}
                </span>
              </span>
              <Link
                to={`/returns/new/${employee.id}`}
                className={buttonClass()}
                aria-label={`Record return of ${employee.fullName}`}
              >
                Record return
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  </div>
);

/** Only shown when something does not match (BR-20). */
const SalesGaps = ({ rows }: { rows: DashboardDto['salesGaps'] }) => (
  <div className="mb-8">
    <SectionTitle title="Sales that do not match the count (last 7 days)" />
    <Panel>
      <ul>
        {rows.map((g) => (
          <li key={g.returnId} className="border-b border-line px-4 py-3 last:border-0">
            <Link to={`/returns/${g.returnId}`} className="font-medium text-brand hover:underline">
              {g.number}
            </Link>{' '}
            {g.employee.fullName}, {formatDate(g.returnDate)}
            <span className="block text-sm text-warn">
              {[
                g.missingUnits > 0 &&
                  `${plural(g.missingUnits, 'unit')} sold but not entered (${formatMoney(g.missingValue)})`,
                g.extraUnits > 0 &&
                  `${plural(g.extraUnits, 'unit')} entered as sold but brought back`,
              ]
                .filter(Boolean)
                .join('; ')}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  </div>
);

const LowStock = ({ total, items }: DashboardDto['lowStock']) => (
  <div className="min-w-0">
    <SectionTitle
      title="Low stock"
      {...(total > 0 && { to: '/products?low=1', link: `See all (${formatNumber(total)})` })}
    />
    <Panel>
      {items.length === 0 ? (
        <Empty>No product is running low.</Empty>
      ) : (
        <Table
          caption="Low stock"
          rows={items}
          rowKey={(p) => p.id}
          columns={[
            { header: 'Product', cell: (p) => p.name },
            { header: 'In shop', right: true, cell: (p) => formatNumber(p.shopStock) },
            { header: 'Warn at', right: true, cell: (p) => formatNumber(p.lowStockLevel) },
          ]}
        />
      )}
    </Panel>
  </div>
);
