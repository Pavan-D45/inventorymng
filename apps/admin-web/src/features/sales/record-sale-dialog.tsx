/** One sale on the employee's phone: what, how many, how it was paid (US-26). */
import type { HeldStockItemDto, PaymentMethod, SaleDto } from '@em/shared';
import { useState, type FormEvent } from 'react';
import { useToast } from '../../components/toast';
import {
  Button,
  Dialog,
  DialogButtons,
  Empty,
  ErrorAlert,
  Loaded,
  SelectField,
  TextField,
} from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { formatMoney, formatNumber, fromPaise, parseQuantity, toPaise } from '../../lib/format';
import { useGet, useSave } from '../../lib/queries';
import { useSaveKey } from '../../lib/use-save-key';
import { methodNames, methods } from './sale-parts';

export function RecordSaleDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const stock = useGet<{ items: HeldStockItemDto[] }>('/me/stock');
  const [productId, setProductId] = useState('');
  const [text, setText] = useState('1');
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [checked, setChecked] = useState(false);
  const saveKey = useSaveKey();
  const save = useSave((body: object) =>
    api<SaleDto>('/me/sales', { method: 'POST', body, idempotencyKey: saveKey.keyFor(body) }),
  );

  const form = (items: HeldStockItemDto[]) => {
    const sellable = items.filter((i) => i.quantity > i.enteredSold);
    // After a lost answer the sale may exist already, so its product stays choosable.
    const item = items.find((i) => i.productId === productId);
    const left = item ? item.quantity - item.enteredSold : 0;
    const quantity = parseQuantity(text);
    const retry = save.error instanceof ApiError && save.error.status === 0;
    const problem =
      quantity === null || quantity < 1
        ? 'Enter a whole number, 1 or more'
        : item && quantity > left && !retry
          ? `You have only ${formatNumber(left)} left to sell`
          : undefined;

    const submit = (e: FormEvent) => {
      e.preventDefault();
      setChecked(true);
      if (!item || problem || !method || save.isPending) return;
      save.mutate(
        { productId, quantity, paymentMethod: method, priceSeen: item.price },
        {
          onSuccess: (s) => {
            toast(`Saved: ${formatMoney(s.amount)}, ${methodNames[s.paymentMethod]}`);
            onClose();
          },
          onError: (error) => {
            // The price or the stock is not what this form shows: show the current numbers.
            if (error instanceof ApiError && error.status >= 400) void stock.refetch();
          },
        },
      );
    };

    if (sellable.length === 0 && !item) {
      return (
        <>
          <Empty>You have nothing left to sell.</Empty>
          <DialogButtons>
            <Button look="secondary" onClick={onClose}>
              Close
            </Button>
          </DialogButtons>
        </>
      );
    }
    return (
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={save.error} />
        <SelectField
          label="Product"
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          error={checked && !item ? 'Choose what you sold' : undefined}
        >
          <option value="">Choose…</option>
          {items
            .filter((i) => i.quantity > i.enteredSold || i.productId === productId)
            .map((i) => (
              <option key={i.productId} value={i.productId}>
                {i.name} ({formatNumber(i.quantity - i.enteredSold)} left)
              </option>
            ))}
        </SelectField>
        <TextField
          label="Quantity"
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          error={checked || (item && text !== '') ? problem : undefined}
        />
        <fieldset>
          <legend className="mb-1 text-sm font-medium">How did the customer pay?</legend>
          <div className="grid grid-cols-2 gap-2">
            {methods.map((m) => (
              <label
                key={m}
                className="flex min-h-12 cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-sm font-medium has-checked:border-brand has-checked:bg-brand-soft has-checked:text-brand"
              >
                <input
                  type="radio"
                  name="method"
                  className="accent-brand"
                  checked={method === m}
                  onChange={() => setMethod(m)}
                />
                {methodNames[m]}
              </label>
            ))}
          </div>
          {checked && !method && (
            <p className="mt-1 text-sm text-bad">Choose how the customer paid</p>
          )}
        </fieldset>
        {item && (
          <p className="flex items-baseline justify-between border-t border-line pt-3">
            <span className="text-sm text-muted">Amount at {formatMoney(item.price)} each</span>
            <strong className="text-xl tabular-nums">
              {formatMoney(fromPaise(toPaise(item.price) * BigInt(quantity ?? 0)))}
            </strong>
          </p>
        )}
        <DialogButtons>
          <Button look="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            Save sale
          </Button>
        </DialogButtons>
      </form>
    );
  };

  return (
    <Dialog title="Record sale" onClose={onClose} busy={save.isPending}>
      <Loaded query={stock}>{({ items }) => form(items)}</Loaded>
    </Dialog>
  );
}
