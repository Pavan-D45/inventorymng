/** Put stock on the shop's shelf: a delivery, or the count on the very first day. */
import type { StockEntryResult } from '@em/shared';
import { useState } from 'react';
import {
  LineEditor,
  lineProblem,
  LineSummary,
  toItems,
  type Line,
} from '../../components/line-editor';
import { useToast } from '../../components/toast';
import {
  Button,
  Dialog,
  DialogButtons,
  ErrorAlert,
  PageHeader,
  Panel,
  SelectField,
  TextField,
} from '../../components/ui';
import { api } from '../../lib/api';
import { plural } from '../../lib/format';
import { useSave } from '../../lib/queries';
import { useSaveKey } from '../../lib/use-save-key';

type Kind = 'receipts' | 'opening-stock';

export function ReceivePage() {
  const toast = useToast();
  const [kind, setKind] = useState<Kind>('receipts');
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const saveKey = useSaveKey();
  const save = useSave(() => {
    const body = { lines: toItems(lines), ...(kind === 'receipts' && { note }) };
    return api<StockEntryResult>(`/inventory/${kind}`, {
      method: 'POST',
      body,
      idempotencyKey: saveKey.keyFor({ kind, body }),
    });
  });

  const review = () => {
    setChecked(true);
    if (lines.length > 0 && lines.every((l) => !lineProblem(l, false))) {
      save.reset();
      setConfirming(true);
    }
  };
  const confirm = () =>
    save.mutate(undefined, {
      onSuccess: () => {
        saveKey.reset();
        toast(`Stock saved: ${plural(lines.length, 'product')}`);
        setLines([]);
        setNote('');
        setChecked(false);
        setConfirming(false);
      },
    });

  return (
    <>
      <PageHeader title="Receive stock" />
      <div className="space-y-4">
        <Panel className="grid gap-4 p-4 sm:grid-cols-2">
          <SelectField
            label="What is this?"
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind)}
            hint={
              kind === 'receipts'
                ? 'Adds to what the shop already has.'
                : 'Only once per product, before anything else happens to it.'
            }
          >
            <option value="receipts">New delivery</option>
            <option value="opening-stock">Opening stock (first count)</option>
          </SelectField>
          {kind === 'receipts' && (
            <TextField
              label="Note (optional)"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Panel>
        <LineEditor lines={lines} onChange={setLines} limitToShop={false} showProblems={checked} />
        <div className="flex justify-end">
          <Button onClick={review} disabled={lines.length === 0}>
            Review
          </Button>
        </div>
      </div>
      {confirming && (
        <Dialog
          title={kind === 'receipts' ? 'Add this delivery?' : 'Save this opening stock?'}
          onClose={() => setConfirming(false)}
          busy={save.isPending}
        >
          <div className="space-y-4">
            <ErrorAlert error={save.error} />
            <LineSummary lines={lines} />
          </div>
          <DialogButtons>
            <Button look="secondary" onClick={() => setConfirming(false)} disabled={save.isPending}>
              Go back
            </Button>
            <Button onClick={confirm} busy={save.isPending}>
              Add to shop stock
            </Button>
          </DialogButtons>
        </Dialog>
      )}
    </>
  );
}
