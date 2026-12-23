/** The evening screen: count what came back; the rest was sold (US-22). */
import type { EmployeeDto, HeldStockItemDto, ReturnDto } from '@em/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useToast } from '../../components/toast';
import {
  Alert,
  Button,
  Dialog,
  DialogButtons,
  Empty,
  ErrorAlert,
  inputClass,
  Loaded,
  PageHeader,
  Panel,
  Table,
  TextField,
} from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import {
  formatMoney,
  formatNumber,
  fromPaise,
  parseQuantity,
  plural,
  toPaise,
} from '../../lib/format';
import { useGet, useSave } from '../../lib/queries';
import { useSaveKey } from '../../lib/use-save-key';

export function RecordReturnPage() {
  const { employeeId = '' } = useParams();
  const employee = useGet<EmployeeDto>(`/employees/${employeeId}`);
  const stock = useQuery({
    queryKey: ['held-while-counting', employeeId],
    queryFn: () => api<{ items: HeldStockItemDto[] }>(`/employees/${employeeId}/stock`),
    // The numbers must NOT change by themselves while the admin counts against
    // them: the server compares them on saving (heldSeen) to catch a change.
    staleTime: Infinity,
    gcTime: 0,
  });
  return (
    <Loaded query={employee}>
      {(e) => (
        <>
          <Link to="/returns" className="text-sm font-medium text-brand hover:underline">
            All returns
          </Link>
          <PageHeader title={`Record return: ${e.fullName}`} />
          <Loaded query={stock}>
            {({ items }) =>
              items.length === 0 ? (
                <Panel>
                  <Empty>{e.fullName} holds no stock, so there is nothing to return.</Empty>
                </Panel>
              ) : (
                <ReturnForm
                  employee={e}
                  held={items}
                  reload={async () => (await stock.refetch()).data?.items ?? []}
                />
              )
            }
          </Loaded>
        </>
      )}
    </Loaded>
  );
}

/** One product with what was typed: `sold` is null until the count is valid. */
function countLine(item: HeldStockItemDto, typed: string) {
  const unsold = parseQuantity(typed);
  if (typed.trim() === '') return { problem: 'Count this product (0 if all sold)', sold: null };
  if (unsold === null) return { problem: 'Enter a whole number', sold: null };
  if (unsold > item.quantity) {
    return { problem: `Cannot be more than ${formatNumber(item.quantity)}`, sold: null };
  }
  const sold = item.quantity - unsold;
  return { problem: null, sold, unsold, value: toPaise(item.price) * BigInt(sold) };
}

function ReturnForm({
  employee,
  held,
  reload,
}: {
  employee: EmployeeDto;
  held: HeldStockItemDto[];
  reload: () => Promise<HeldStockItemDto[]>;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const saveKey = useSaveKey();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [changed, setChanged] = useState(false);

  const rows = held.map((item) => {
    const text = typed[item.productId] ?? '';
    return { item, text, ...countLine(item, text) };
  });
  /** Where the count and the employee's own sales disagree. It warns, it never blocks (BR-20). */
  const gaps = rows.flatMap((r) => {
    if (r.sold === null || r.sold === r.item.enteredSold) return [];
    const missing = r.sold - r.item.enteredSold;
    return missing > 0
      ? `${r.item.name}: ${formatNumber(missing)} sold but not entered`
      : `${r.item.name}: ${formatNumber(-missing)} entered as sold but brought back`;
  });
  const complete = rows.every((r) => r.problem === null);
  const totals = {
    held: rows.reduce((n, r) => n + r.item.quantity, 0),
    unsold: rows.reduce((n, r) => n + (r.unsold ?? 0), 0),
    sold: rows.reduce((n, r) => n + (r.sold ?? 0), 0),
    value: fromPaise(rows.reduce((n, r) => n + (r.value ?? 0n), 0n)),
  };

  const save = useSave(() => {
    const body = {
      employeeId: employee.id,
      notes,
      items: rows.map((r) => ({
        productId: r.item.productId,
        heldSeen: r.item.quantity,
        unsold: r.unsold,
      })),
    };
    return api<ReturnDto>('/returns', {
      method: 'POST',
      body,
      idempotencyKey: saveKey.keyFor(body),
    });
  });

  /** Reads the current numbers and empties the counts of products whose held number moved. */
  const refresh = async () => {
    const before = new Map(held.map((h) => [h.productId, h.quantity]));
    const now = await reload();
    const same = now.filter((h) => before.get(h.productId) === h.quantity);
    setTyped((all) => Object.fromEntries(same.map((h) => [h.productId, all[h.productId] ?? ''])));
    return same.length !== held.length || now.length !== held.length;
  };
  const checkAgain = async () => {
    setChanged(await refresh());
  };

  const review = () => {
    setChecked(true);
    if (complete) {
      save.reset();
      setChanged(false);
      setConfirming(true);
    }
  };
  const confirm = () =>
    save.mutate(undefined, {
      onSuccess: (r) => {
        saveKey.reset();
        toast(`${r.number}: ${plural(r.totalSoldUnits, 'unit')} sold`);
        void navigate(`/returns/${r.id}`);
      },
      onError: async (error) => {
        if (!(error instanceof ApiError) || error.status < 400 || error.status >= 500) return;
        setConfirming(false);
        if (error.code !== 'HELD_STOCK_CHANGED') return;
        // Show the current numbers and ask for a new count where they differ.
        await refresh();
        setChanged(true);
      },
    });

  return (
    <div className="space-y-4">
      {changed ? (
        <Alert tone="warn">
          The stock {employee.fullName} holds changed while you were counting. The table now shows
          the current numbers: count the empty lines again.
        </Alert>
      ) : (
        !confirming && <ErrorAlert error={save.error} />
      )}
      <Panel>
        <Table
          caption="What came back"
          rows={rows}
          rowKey={(r) => r.item.productId}
          columns={[
            { header: 'Product', cell: (r) => r.item.name },
            { header: 'Held', right: true, cell: (r) => formatNumber(r.item.quantity) },
            {
              header: 'Unsold',
              right: true,
              cell: (r) => {
                const problem = r.problem && (checked || r.text !== '') ? r.problem : null;
                return (
                  <div className="ml-auto w-32">
                    <input
                      aria-label={`Unsold ${r.item.name}`}
                      aria-invalid={problem ? true : undefined}
                      inputMode="numeric"
                      autoComplete="off"
                      className={`${inputClass} text-right`}
                      value={r.text}
                      onChange={(e) => setTyped({ ...typed, [r.item.productId]: e.target.value })}
                    />
                    {problem && <p className="mt-1 text-xs text-bad">{problem}</p>}
                  </div>
                );
              },
            },
            {
              header: 'Sold',
              right: true,
              cell: (r) => (r.sold === null ? '' : formatNumber(r.sold)),
            },
            {
              header: 'Sales entered',
              right: true,
              cell: (r) => (
                <span
                  className={
                    r.sold !== null && r.sold !== r.item.enteredSold
                      ? 'font-semibold text-warn'
                      : ''
                  }
                >
                  {formatNumber(r.item.enteredSold)}
                </span>
              ),
            },
            { header: 'Price', right: true, cell: (r) => formatMoney(r.item.price) },
            {
              header: 'Value sold',
              right: true,
              cell: (r) => (r.value === undefined ? '' : formatMoney(fromPaise(r.value))),
            },
          ]}
          footer={
            <tr className="text-right">
              <td className="px-4 py-3 text-left">Total</td>
              <td className="px-4 py-3">{formatNumber(totals.held)}</td>
              <td className="px-4 py-3">{formatNumber(totals.unsold)}</td>
              <td className="px-4 py-3">{formatNumber(totals.sold)}</td>
              <td className="px-4 py-3">
                {formatNumber(rows.reduce((n, r) => n + r.item.enteredSold, 0))}
              </td>
              <td />
              <td className="px-4 py-3">{formatMoney(totals.value)}</td>
            </tr>
          }
        />
      </Panel>
      {gaps.length > 0 && (
        <Alert tone="warn">
          <p>The sales {employee.fullName} entered do not match this count:</p>
          <ul className="my-2 list-disc pl-5">
            {gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
          <p>
            {employee.fullName} can still correct the sales on the phone. You can also save as it
            is; the difference stays visible.
          </p>
          <Button look="secondary" className="mt-3" onClick={() => void checkAgain()}>
            Check again
          </Button>
        </Alert>
      )}
      <Panel className="p-4">
        <TextField
          label="Notes (optional)"
          maxLength={300}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Panel>
      <div className="flex justify-end">
        <Button onClick={review}>Review</Button>
      </div>
      {confirming && (
        <Dialog
          title={`Save ${employee.fullName}'s return?`}
          onClose={() => setConfirming(false)}
          busy={save.isPending}
        >
          <div className="space-y-4">
            <ErrorAlert error={save.error} />
            <dl className="grid grid-cols-2 gap-y-2">
              <dt className="text-muted">Back to the shop</dt>
              <dd className="text-right font-medium">{plural(totals.unsold, 'unit')}</dd>
              <dt className="text-muted">Sold</dt>
              <dd className="text-right font-medium">{plural(totals.sold, 'unit')}</dd>
              <dt className="text-muted">Value sold</dt>
              <dd className="text-right text-lg font-semibold">{formatMoney(totals.value)}</dd>
            </dl>
            {gaps.length > 0 && (
              <Alert tone="warn">Not matching the sales entered. {gaps.join('. ')}.</Alert>
            )}
            <p className="text-sm text-muted">
              Afterwards {employee.fullName} holds nothing. A saved return cannot be changed.
            </p>
          </div>
          <DialogButtons>
            <Button look="secondary" onClick={() => setConfirming(false)} disabled={save.isPending}>
              Go back
            </Button>
            <Button onClick={confirm} busy={save.isPending}>
              Save return
            </Button>
          </DialogButtons>
        </Dialog>
      )}
    </div>
  );
}
