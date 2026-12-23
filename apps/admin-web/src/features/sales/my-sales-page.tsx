/** The employee's own sales of one day, and the money to hand over (US-26 to US-28). */
import type { Paginated, SaleDto, SalesSummaryDto } from '@em/shared';
import { useState, type FormEvent } from 'react';
import { useToast } from '../../components/toast';
import {
  Button,
  Dialog,
  DialogButtons,
  Empty,
  ErrorAlert,
  Loaded,
  PageHeader,
  Pager,
  Panel,
  TextField,
} from '../../components/ui';
import { api } from '../../lib/api';
import { formatDateTime, formatMoney, plural, todayInIndia } from '../../lib/format';
import { useList, useSave } from '../../lib/queries';
import { RecordSaleDialog } from './record-sale-dialog';
import { methodNames, Received, SaleState } from './sale-parts';

export function MySalesPage() {
  const [day, setDay] = useState(todayInIndia);
  const [page, setPage] = useState(1);
  const [recording, setRecording] = useState(false);
  const [cancelling, setCancelling] = useState<SaleDto | null>(null);
  const summary = useList<SalesSummaryDto>('/me/sales/summary', { from: day, to: day });
  const sales = useList<Paginated<SaleDto>>('/me/sales', { from: day, to: day, page });
  return (
    <>
      <PageHeader title="My sales">
        <Button onClick={() => setRecording(true)}>Record sale</Button>
      </PageHeader>
      <div className="mb-4">
        <TextField
          label="Day"
          type="date"
          max={todayInIndia()}
          value={day}
          onChange={(e) => {
            setDay(e.target.value || todayInIndia());
            setPage(1);
          }}
        />
      </div>
      <Loaded query={summary}>
        {(s) => <Received title="Amount received" total={s.total} byMethod={s.byMethod} />}
      </Loaded>
      <Panel className="mt-4">
        <Loaded query={sales}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>No sales entered on this day.</Empty>
            ) : (
              <>
                <ul>
                  {data.items.map((s) => (
                    <li key={s.id} className="border-b border-line px-4 py-3 last:border-0">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 font-medium break-words">
                          {s.quantity} × {s.product.name}
                        </span>
                        <span
                          className={`font-semibold tabular-nums ${s.cancelledAt ? 'text-muted line-through' : ''}`}
                        >
                          {formatMoney(s.amount)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-sm">
                        <span className="text-muted">
                          {methodNames[s.paymentMethod]}, {formatDateTime(s.createdAt).slice(-5)}
                        </span>
                        {s.cancelledAt || s.return ? (
                          <SaleState sale={s} />
                        ) : (
                          <Button
                            look="quiet"
                            aria-label={`Cancel sale of ${s.product.name}`}
                            onClick={() => setCancelling(s)}
                          >
                            Cancel sale
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                <Pager {...data} onPage={setPage} />
              </>
            )
          }
        </Loaded>
      </Panel>
      {recording && <RecordSaleDialog onClose={() => setRecording(false)} />}
      {cancelling && <CancelSaleDialog sale={cancelling} onClose={() => setCancelling(null)} />}
    </>
  );
}

function CancelSaleDialog({ sale, onClose }: { sale: SaleDto; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const save = useSave(() =>
    api(`/me/sales/${sale.id}/cancel`, { method: 'POST', body: { reason } }),
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (!reason.trim() || save.isPending) return;
    save.mutate(undefined, {
      onSuccess: () => {
        toast('Sale cancelled');
        onClose();
      },
    });
  };
  return (
    <Dialog title="Cancel this sale?" onClose={onClose} busy={save.isPending}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={save.error} />
        <p className="text-sm">
          {plural(sale.quantity, 'unit')} of {sale.product.name}, {formatMoney(sale.amount)} (
          {methodNames[sale.paymentMethod]}). It stays in the list, marked as cancelled, and the
          owner can see your reason.
        </p>
        <TextField
          label="Reason"
          autoFocus
          maxLength={300}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          error={checked && !reason.trim() ? 'Enter a reason' : undefined}
        />
        <DialogButtons>
          <Button look="secondary" onClick={onClose} disabled={save.isPending}>
            Keep it
          </Button>
          <Button type="submit" look="danger" busy={save.isPending}>
            Cancel sale
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
