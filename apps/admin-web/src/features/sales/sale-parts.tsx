/** Pieces shared by the owner's and the employee's sales screens. */
import { PaymentMethod, type AmountByMethod, type SaleDto } from '@em/shared';
import { Tag } from '../../components/ui';
import { formatDateTime, formatMoney } from '../../lib/format';

export const methods = Object.values(PaymentMethod);
export const methodNames: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank transfer',
};

/** The money of a period: one total, and how it was paid. */
export function Received({
  title,
  total,
  byMethod,
}: {
  title: string;
  total: string;
  byMethod: AmountByMethod;
}) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg border border-line bg-white p-4 lg:grid-cols-[1.5fr_repeat(4,1fr)]">
      <div className="col-span-2 lg:col-span-1">
        <dt className="text-sm text-muted">{title}</dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(total)}</dd>
      </div>
      {methods.map((m) => (
        <div key={m}>
          <dt className="text-sm text-muted">{methodNames[m]}</dt>
          <dd className="mt-1 font-semibold tabular-nums">{formatMoney(byMethod[m])}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SaleState({ sale }: { sale: SaleDto }) {
  if (sale.cancelledAt) {
    return (
      <span title={`Cancelled ${formatDateTime(sale.cancelledAt)}`}>
        <Tag tone="bad">Cancelled</Tag>{' '}
        <span className="text-sm text-muted">{sale.cancelReason}</span>
      </span>
    );
  }
  return sale.return ? <Tag>{sale.return.number}</Tag> : <Tag tone="good">Open</Tag>;
}
