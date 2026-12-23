/** "Which products, how many of each": used to receive stock and to allocate it. */
import type { ProductDto } from '@em/shared';
import { formatNumber, parseQuantity, plural } from '../lib/format';
import { ProductPicker } from './product-picker';
import { Button, Empty, inputClass, Panel, Table } from './ui';

export interface Line {
  productId: string;
  name: string;
  shopStock: number;
  /** What was typed; it becomes a number when checked. */
  quantity: string;
}

/** What is wrong with a line, or null. */
export function lineProblem(line: Line, limitToShop: boolean): string | null {
  const n = parseQuantity(line.quantity);
  if (line.quantity.trim() === '') return 'Enter a quantity';
  if (n === null || n < 1) return 'Enter a whole number, 1 or more';
  if (limitToShop && n > line.shopStock) return `Only ${formatNumber(line.shopStock)} in the shop`;
  return null;
}

export const totalUnits = (lines: Line[]) =>
  lines.reduce((sum, l) => sum + (parseQuantity(l.quantity) ?? 0), 0);

export const toItems = (lines: Line[]) =>
  lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) }));

export function LineEditor({
  lines,
  onChange,
  limitToShop,
  showProblems,
}: {
  lines: Line[];
  onChange: (lines: Line[]) => void;
  /** Allocating cannot take more than the shop has; receiving has no limit. */
  limitToShop: boolean;
  /** Empty boxes are only marked after the first try to continue. */
  showProblems: boolean;
}) {
  const add = (p: ProductDto) =>
    onChange([...lines, { productId: p.id, name: p.name, shopStock: p.shopStock, quantity: '' }]);
  const setQuantity = (id: string, quantity: string) =>
    onChange(lines.map((l) => (l.productId === id ? { ...l, quantity } : l)));

  return (
    <Panel>
      <div className="p-4">
        <ProductPicker chosen={lines.map((l) => l.productId)} onPick={add} />
      </div>
      {lines.length === 0 ? (
        <Empty>No products added yet. Search above to add the first one.</Empty>
      ) : (
        <>
          <Table
            caption="Products and quantities"
            rows={lines}
            rowKey={(l) => l.productId}
            columns={[
              { header: 'Product', cell: (l) => l.name },
              { header: 'In shop', right: true, cell: (l) => formatNumber(l.shopStock) },
              {
                header: 'Quantity',
                right: true,
                cell: (l) => {
                  const problem =
                    showProblems || l.quantity !== '' ? lineProblem(l, limitToShop) : null;
                  return (
                    <div className="ml-auto w-32">
                      <input
                        aria-label={`Quantity of ${l.name}`}
                        aria-invalid={problem ? true : undefined}
                        inputMode="numeric"
                        autoComplete="off"
                        autoFocus={l.quantity === ''}
                        className={`${inputClass} text-right`}
                        value={l.quantity}
                        onChange={(e) => setQuantity(l.productId, e.target.value)}
                      />
                      {problem && <p className="mt-1 text-xs text-bad">{problem}</p>}
                    </div>
                  );
                },
              },
              {
                header: 'Remove',
                right: true,
                cell: (l) => (
                  <Button
                    look="quiet"
                    aria-label={`Remove ${l.name}`}
                    onClick={() => onChange(lines.filter((x) => x.productId !== l.productId))}
                  >
                    Remove
                  </Button>
                ),
              },
            ]}
          />
          <p className="border-t border-line px-4 py-3 text-sm font-semibold">
            Total: {plural(lines.length, 'product')}, {plural(totalUnits(lines), 'unit')}
          </p>
        </>
      )}
    </Panel>
  );
}

/** The confirmation summary (NFR-15). */
export const LineSummary = ({ lines }: { lines: Line[] }) => (
  <div className="max-h-[50vh] overflow-y-auto rounded-md border border-line">
    <Table
      caption="Summary"
      rows={lines}
      rowKey={(l) => l.productId}
      columns={[
        { header: 'Product', cell: (l) => l.name },
        { header: 'Quantity', right: true, cell: (l) => formatNumber(Number(l.quantity)) },
      ]}
      footer={
        <tr>
          <td className="px-4 py-3">{plural(lines.length, 'product')}</td>
          <td className="px-4 py-3 text-right">{plural(totalUnits(lines), 'unit')}</td>
        </tr>
      }
    />
  </div>
);
