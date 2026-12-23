/** New stock of ONE product: its name and how many came. Whole deliveries use the Receive stock page. */
import type { ProductDto, StockEntryResult } from '@em/shared';
import { useState, type FormEvent } from 'react';
import { ProductPicker } from '../../components/product-picker';
import { useToast } from '../../components/toast';
import { Button, Dialog, DialogButtons, ErrorAlert, TextField } from '../../components/ui';
import { api } from '../../lib/api';
import { formatNumber, parseQuantity } from '../../lib/format';
import { useSave } from '../../lib/queries';
import { useSaveKey } from '../../lib/use-save-key';

export function AddStockDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [product, setProduct] = useState<ProductDto | null>(null);
  const [text, setText] = useState('');
  const [checked, setChecked] = useState(false);
  const quantity = parseQuantity(text);
  const good = quantity !== null && quantity >= 1 && quantity <= 1_000_000;
  const saveKey = useSaveKey();
  const save = useSave((line: { productId: string; quantity: number }) => {
    const body = { lines: [line] };
    return api<StockEntryResult>('/inventory/receipts', {
      method: 'POST',
      body,
      idempotencyKey: saveKey.keyFor(body),
    });
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (!product || !good || save.isPending) return;
    save.mutate(
      { productId: product.id, quantity },
      {
        onSuccess: (saved) => {
          const now = saved.lines[0]?.shopStockAfter ?? 0;
          toast(
            `${formatNumber(quantity)} added. ${product.name}: ${formatNumber(now)} in the shop`,
          );
          onClose();
        },
      },
    );
  };

  return (
    <Dialog title="Add stock" onClose={onClose} busy={save.isPending}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={save.error} />
        {product ? (
          <div>
            <p className="mb-1 text-sm font-medium">Product name</p>
            <div className="flex items-center justify-between gap-4 rounded-md border border-line px-3 py-1">
              <span>
                {product.name}{' '}
                <span className="text-sm text-muted">
                  {formatNumber(product.shopStock)} in shop
                </span>
              </span>
              <Button look="quiet" onClick={() => setProduct(null)} disabled={save.isPending}>
                Change
              </Button>
            </div>
          </div>
        ) : (
          <div>
            <ProductPicker inDialog label="Product name" chosen={[]} onPick={setProduct} />
            {checked ? (
              <p className="mt-1 text-sm text-bad">Choose a product from the list</p>
            ) : (
              <p className="mt-1 text-sm text-muted">Not in the list? Use “Add product” first.</p>
            )}
          </div>
        )}
        <TextField
          key={product?.id ?? 'none'} // a new box, so the cursor moves here once a product is chosen
          autoFocus={product !== null}
          label="Quantity"
          inputMode="numeric"
          hint="How many came in"
          value={text}
          onChange={(e) => setText(e.target.value)}
          error={checked && !good ? 'Enter a whole number, 1 or more' : undefined}
        />
        <DialogButtons>
          <Button look="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            Add stock
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
