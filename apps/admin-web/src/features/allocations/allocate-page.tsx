/** The morning screen: give stock to an employee (US-19). */
import type { AllocationDto, EmployeeDto, Paginated } from '@em/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  LineEditor,
  lineProblem,
  LineSummary,
  toItems,
  type Line,
} from '../../components/line-editor';
import { useToast } from '../../components/toast';
import {
  Alert,
  Button,
  Dialog,
  DialogButtons,
  ErrorAlert,
  Loaded,
  PageHeader,
  Panel,
  SelectField,
  TextField,
} from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { formatDate, plural, todayInIndia } from '../../lib/format';
import { useGet, useSave } from '../../lib/queries';
import { useSaveKey } from '../../lib/use-save-key';

export function AllocatePage() {
  const employees = useGet<Paginated<EmployeeDto>>('/employees', {
    status: 'ACTIVE',
    pageSize: 100,
  });
  return (
    <>
      <PageHeader title="Allocate stock">
        <p className="self-center text-sm text-muted">Date: {formatDate(todayInIndia())}</p>
      </PageHeader>
      <Loaded query={employees}>{(data) => <AllocateForm employees={data.items} />}</Loaded>
    </>
  );
}

interface ShortLine {
  productId: string;
  available: number;
}

function AllocateForm({ employees }: { employees: EmployeeDto[] }) {
  const navigate = useNavigate();
  const toast = useToast();
  const saveKey = useSaveKey();
  const [employeeId, setEmployeeId] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const employee = employees.find((e) => e.id === employeeId);

  const save = useSave(() => {
    const body = { employeeId, items: toItems(lines), notes };
    return api<AllocationDto>('/allocations', {
      method: 'POST',
      body,
      idempotencyKey: saveKey.keyFor(body),
    });
  });
  // "No answer" and server faults stay in the dialog, where saving again is safe.
  const refusal =
    save.error instanceof ApiError && save.error.status >= 400 && save.error.status < 500
      ? save.error
      : null;

  const review = () => {
    setChecked(true);
    if (employee && lines.length > 0 && lines.every((l) => !lineProblem(l, true))) {
      setConfirming(true);
    }
  };
  const confirm = () =>
    save.mutate(undefined, {
      onSuccess: (a) => {
        saveKey.reset();
        toast(`${a.number}: ${plural(a.totalUnits, 'unit')} given to ${a.employee.fullName}`);
        void navigate('/allocations');
      },
      onError: (error) => {
        if (!(error instanceof ApiError) || error.status < 400 || error.status >= 500) return;
        setConfirming(false);
        if (error.code === 'INSUFFICIENT_STOCK') {
          // Someone else took stock meanwhile: show the real numbers on the lines.
          const now = new Map(
            (error.details as ShortLine[]).map((d) => [d.productId, d.available]),
          );
          setLines((all) =>
            all.map((l) => ({ ...l, shopStock: now.get(l.productId) ?? l.shopStock })),
          );
        }
      },
    });

  return (
    <div className="space-y-4">
      {refusal?.code === 'PREVIOUS_DAY_STOCK_UNRETURNED' && employee ? (
        <Alert tone="bad">
          {employee.fullName} still holds stock from an earlier day, so nothing was allocated.{' '}
          <Link to={`/returns/new/${employee.id}`} className="underline underline-offset-2">
            Record the return first
          </Link>
        </Alert>
      ) : (
        !confirming && <ErrorAlert error={refusal} />
      )}
      <Panel className="grid gap-4 p-4 sm:grid-cols-2">
        <SelectField
          label="Employee"
          value={employeeId}
          onChange={(e) => {
            save.reset();
            setEmployeeId(e.target.value);
          }}
          error={checked && !employee ? 'Choose an employee' : undefined}
        >
          <option value="">Choose…</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.fullName} ({e.code})
            </option>
          ))}
        </SelectField>
        <TextField
          label="Notes (optional)"
          maxLength={300}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Panel>
      {employee && employee.unitsHeld > 0 && !refusal && (
        <Alert tone="warn">
          {employee.fullName} already holds {plural(employee.unitsHeld, 'unit')}. You can add more
          if they are from today; stock from an earlier day must be returned first.
        </Alert>
      )}
      <LineEditor lines={lines} onChange={setLines} limitToShop showProblems={checked} />
      <div className="flex justify-end">
        <Button onClick={review} disabled={lines.length === 0}>
          Review
        </Button>
      </div>
      {confirming && employee && (
        <Dialog
          title={`Give this stock to ${employee.fullName}?`}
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
              Allocate stock
            </Button>
          </DialogButtons>
        </Dialog>
      )}
    </div>
  );
}
