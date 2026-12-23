/**
 * Make the system match a physical count (US-17). The admin types what is on
 * the shelf; the difference is worked out here. The server refuses if the shop
 * number is no longer the one shown, because the difference would be wrong.
 */
import type { StockEntryResult } from '@em/shared';
import { useState } from 'react';
import { ProductPicker } from '../../components/product-picker';
import { useToast } from '../../components/toast';
import {
  Alert,
  Button,
  Dialog,
  DialogButtons,
  Empty,
  ErrorAlert,
  inputClass,
  PageHeader,
  Panel,
  Table,
  TextField,
} from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { formatNumber, parseQuantity, plural } from '../../lib/format';
import { useSave } from '../../lib/queries';
import { useSaveKey } from '../../lib/use-save-key';

interface CountLine {
  productId: string;
  name: string;
  shopStock: number;
  counted: string;
}

const signed = (n: number) => (n > 0 ? `+${formatNumber(n)}` : formatNumber(n));

export function CorrectPage() {
  const toast = useToast();
  const saveKey = useSaveKey();
  const [lines, setLines] = useState<CountLine[]>([]);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [changed, setChanged] = useState(false);

  const rows = lines.map((l) => {
    const counted = parseQuantity(l.counted);
    return { ...l, difference: counted === null ? null : counted - l.shopStock };
  });
  const different = rows.filter((r) => r.difference !== null && r.difference !== 0);
  const complete = rows.length > 0 && rows.every((r) => r.difference !== null);
  const reasonMissing = reason.trim() === '';

  const save = useSave(() => {
    const body = {
      reason,
      lines: different.map((r) => ({
        productId: r.productId,
        direction: r.difference! > 0 ? 'INCREASE' : 'DECREASE',
        quantity: Math.abs(r.difference!),
        shopStockSeen: r.shopStock,
      })),
    };
    return api<StockEntryResult>('/inventory/adjustments', {
      method: 'POST',
      body,
      idempotencyKey: saveKey.keyFor(body),
    });
  });

  const review = () => {
    setChecked(true);
    if (complete && different.length > 0 && !reasonMissing) {
      save.reset();
      setChanged(false);
      setConfirming(true);
    }
  };
  const confirm = () =>
    save.mutate(undefined, {
      onSuccess: () => {
        saveKey.reset();
        toast(`Stock corrected: ${plural(different.length, 'product')}`);
        setLines([]);
        setReason('');
        setChecked(false);
        setConfirming(false);
      },
      onError: (error) => {
        if (!(error instanceof ApiError) || error.status < 400 || error.status >= 500) return;
        setConfirming(false);
        if (error.code !== 'SHOP_STOCK_CHANGED') return;
        // Show the real numbers and ask for a new count of only those products.
        const now = new Map(
          (error.details as { productId: string; shopStock: number }[]).map((d) => [
            d.productId,
            d.shopStock,
          ]),
        );
        setLines((all) =>
          all.map((l) => {
            const shopStock = now.get(l.productId);
            return shopStock === undefined ? l : { ...l, shopStock, counted: '' };
          }),
        );
        setChanged(true);
      },
    });

  return (
    <>
      <PageHeader title="Correct stock" />
      <div className="space-y-4">
        <p className="max-w-prose text-sm text-muted">
          Count what is on the shelf and type that number. The difference is worked out for you and
          stays in the stock history with your reason.
        </p>
        {changed ? (
          <Alert tone="warn">
            Stock moved while you were counting. The table now shows the current numbers: count the
            empty lines again.
          </Alert>
        ) : (
          !confirming && <ErrorAlert error={save.error} />
        )}
        <Panel>
          <div className="p-4">
            <ProductPicker
              label="Add a product you counted"
              chosen={lines.map((l) => l.productId)}
              onPick={(p) =>
                setLines([
                  ...lines,
                  { productId: p.id, name: p.name, shopStock: p.shopStock, counted: '' },
                ])
              }
            />
          </div>
          {rows.length === 0 ? (
            <Empty>No products added yet. Search above to add the first one.</Empty>
          ) : (
            <Table
              caption="Counted products"
              rows={rows}
              rowKey={(r) => r.productId}
              columns={[
                { header: 'Product', cell: (r) => r.name },
                { header: 'In shop', right: true, cell: (r) => formatNumber(r.shopStock) },
                {
                  header: 'Counted',
                  right: true,
                  cell: (r) => {
                    const problem =
                      r.difference === null && (checked || r.counted !== '')
                        ? r.counted.trim() === ''
                          ? 'Enter what you counted'
                          : 'Enter a whole number'
                        : null;
                    return (
                      <div className="ml-auto w-32">
                        <input
                          aria-label={`Counted ${r.name}`}
                          aria-invalid={problem ? true : undefined}
                          inputMode="numeric"
                          autoComplete="off"
                          autoFocus={r.counted === ''}
                          className={`${inputClass} text-right`}
                          value={r.counted}
                          onChange={(e) =>
                            setLines(
                              lines.map((l) =>
                                l.productId === r.productId ? { ...l, counted: e.target.value } : l,
                              ),
                            )
                          }
                        />
                        {problem && <p className="mt-1 text-xs text-bad">{problem}</p>}
                      </div>
                    );
                  },
                },
                {
                  header: 'Difference',
                  right: true,
                  cell: (r) => (r.difference === null ? '' : signed(r.difference)),
                },
                {
                  header: 'Remove',
                  right: true,
                  cell: (r) => (
                    <Button
                      look="quiet"
                      aria-label={`Remove ${r.name}`}
                      onClick={() => setLines(lines.filter((l) => l.productId !== r.productId))}
                    >
                      Remove
                    </Button>
                  ),
                },
              ]}
            />
          )}
        </Panel>
        <Panel className="p-4">
          <TextField
            label="Reason"
            maxLength={300}
            hint="For example: monthly count, damaged box, found in the back room"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={checked && reasonMissing ? 'Enter a reason' : undefined}
          />
        </Panel>
        {checked && complete && different.length === 0 && (
          <Alert tone="warn">Every count matches the system, so there is nothing to correct.</Alert>
        )}
        <div className="flex justify-end">
          <Button onClick={review} disabled={lines.length === 0}>
            Review
          </Button>
        </div>
      </div>
      {confirming && (
        <Dialog
          title="Correct the shop stock?"
          onClose={() => setConfirming(false)}
          busy={save.isPending}
        >
          <div className="space-y-4">
            <ErrorAlert error={save.error} />
            <div className="max-h-[50vh] overflow-y-auto rounded-md border border-line">
              <Table
                caption="Corrections"
                rows={different}
                rowKey={(r) => r.productId}
                columns={[
                  { header: 'Product', cell: (r) => r.name },
                  { header: 'Now', right: true, cell: (r) => formatNumber(r.shopStock) },
                  { header: 'Change', right: true, cell: (r) => signed(r.difference ?? 0) },
                  { header: 'After', right: true, cell: (r) => formatNumber(Number(r.counted)) },
                ]}
              />
            </div>
            <p className="text-sm text-muted">Reason: {reason}</p>
          </div>
          <DialogButtons>
            <Button look="secondary" onClick={() => setConfirming(false)} disabled={save.isPending}>
              Go back
            </Button>
            <Button onClick={confirm} busy={save.isPending}>
              Correct stock
            </Button>
          </DialogButtons>
        </Dialog>
      )}
    </>
  );
}
