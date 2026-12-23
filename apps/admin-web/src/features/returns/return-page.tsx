import type { MyReturnDto, ReturnDto } from '@em/shared';
import { Link, useParams } from 'react-router';
import { Alert, Loaded, PageHeader, Panel, Table } from '../../components/ui';
import { formatDate, formatDateTime, formatMoney, formatNumber } from '../../lib/format';
import { useGet } from '../../lib/queries';

type Item = MyReturnDto['items'][number];

export function ReturnView({
  value: r,
  showMoney = false,
}: {
  value: MyReturnDto;
  /** Prices are for the admin; on an employee's phone there is only room for the counts. */
  showMoney?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <span>{formatDate(r.returnDate)}</span>
        <span>
          {r.employee.fullName} ({r.employee.code})
        </span>
      </div>
      {showMoney && r.items.some((i) => i.enteredSold !== i.sold) && (
        <Alert tone="warn">
          The sales {r.employee.fullName} entered do not match the units sold. See the column “Sales
          entered”.
        </Alert>
      )}
      <Panel>
        <Table
          caption={`Products in ${r.number}`}
          rows={r.items}
          rowKey={(i) => i.productId}
          columns={[
            { header: 'Product', cell: (i) => i.name },
            { header: 'Held', right: true, cell: (i) => formatNumber(i.held) },
            { header: 'Unsold', right: true, cell: (i) => formatNumber(i.unsold) },
            { header: 'Sold', right: true, cell: (i) => formatNumber(i.sold) },
            ...(showMoney
              ? [
                  { header: 'Price', right: true, cell: (i: Item) => formatMoney(i.unitPrice) },
                  {
                    header: 'Value sold',
                    right: true,
                    cell: (i: Item) => formatMoney(i.soldValue),
                  },
                  {
                    header: 'Sales entered',
                    right: true,
                    cell: (i: Item) => (
                      <span className={i.enteredSold === i.sold ? '' : 'font-semibold text-warn'}>
                        {formatNumber(i.enteredSold)}
                      </span>
                    ),
                  },
                  {
                    header: 'Received',
                    right: true,
                    cell: (i: Item) => formatMoney(i.received),
                  },
                ]
              : []),
          ]}
          footer={
            <tr className="text-right">
              <td className="px-4 py-3 text-left">Total</td>
              <td className="px-4 py-3">{formatNumber(r.totalHeldUnits)}</td>
              <td className="px-4 py-3">{formatNumber(r.totalUnsoldUnits)}</td>
              <td className="px-4 py-3">{formatNumber(r.totalSoldUnits)}</td>
              {showMoney && (
                <>
                  <td />
                  <td className="px-4 py-3">{formatMoney(r.totalSoldValue)}</td>
                  <td className="px-4 py-3">{formatNumber(r.totalEnteredSold)}</td>
                  <td className="px-4 py-3">{formatMoney(r.totalReceived)}</td>
                </>
              )}
            </tr>
          }
        />
      </Panel>
      {r.notes && <p className="text-sm">Notes: {r.notes}</p>}
    </div>
  );
}

export function ReturnPage() {
  const { id = '' } = useParams();
  const query = useGet<ReturnDto>(`/returns/${id}`);
  return (
    <Loaded query={query}>
      {(r) => (
        <>
          <Link to="/returns" className="text-sm font-medium text-brand hover:underline">
            All returns
          </Link>
          <PageHeader title={r.number} />
          <ReturnView value={r} showMoney />
          <p className="mt-4 text-sm text-muted">
            Recorded by {r.createdBy.login} on {formatDateTime(r.createdAt)}. The price is the one
            on that day.
          </p>
        </>
      )}
    </Loaded>
  );
}
