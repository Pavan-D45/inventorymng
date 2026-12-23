/** One allocation. The admin sees who recorded it and can cancel it; an employee only reads. */
import type { AllocationDto, MyAllocationDto } from '@em/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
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
  Table,
  TextField,
} from '../../components/ui';
import { api } from '../../lib/api';
import { formatDate, formatDateTime, formatNumber, plural } from '../../lib/format';
import { useGet, useSave } from '../../lib/queries';
import { StatusTag } from './allocations-page';

export function AllocationView({ allocation: a }: { allocation: MyAllocationDto }) {
  return (
    <div className="space-y-4">
      {a.status === 'CANCELLED' && (
        <Alert tone="bad">
          Cancelled {a.cancelledAt && `on ${formatDateTime(a.cancelledAt)}`}. Reason:{' '}
          {a.cancelReason}
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span>{formatDate(a.allocationDate)}</span>
        <span>
          {a.employee.fullName} ({a.employee.code})
        </span>
        <StatusTag status={a.status} />
      </div>
      <Panel>
        <Table
          caption={`Products in ${a.number}`}
          rows={a.items}
          rowKey={(i) => i.productId}
          columns={[
            { header: 'Product', cell: (i) => i.name },
            { header: 'Units', right: true, cell: (i) => formatNumber(i.quantity) },
          ]}
          footer={
            <tr>
              <td className="px-4 py-3">{plural(a.productCount, 'product')}</td>
              <td className="px-4 py-3 text-right">{formatNumber(a.totalUnits)}</td>
            </tr>
          }
        />
      </Panel>
      {a.notes && <p className="text-sm">Notes: {a.notes}</p>}
    </div>
  );
}

export function AllocationPage() {
  const { id = '' } = useParams();
  const query = useGet<AllocationDto>(`/allocations/${id}`);
  const [cancelling, setCancelling] = useState(false);
  return (
    <Loaded query={query}>
      {(a) => (
        <>
          <Link to="/allocations" className="text-sm font-medium text-brand hover:underline">
            All allocations
          </Link>
          <PageHeader title={a.number}>
            {a.status === 'COMPLETED' && (
              <Button look="secondary" onClick={() => setCancelling(true)}>
                Cancel allocation
              </Button>
            )}
          </PageHeader>
          <AllocationView allocation={a} />
          <p className="mt-4 text-sm text-muted">
            Recorded by {a.createdBy.login} on {formatDateTime(a.createdAt)}
            {a.cancelledBy && `, cancelled by ${a.cancelledBy.login}`}
          </p>
          {cancelling && <CancelDialog allocation={a} onClose={() => setCancelling(false)} />}
        </>
      )}
    </Loaded>
  );
}

function CancelDialog({ allocation, onClose }: { allocation: AllocationDto; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const save = useSave(() =>
    api(`/allocations/${allocation.id}/cancel`, { method: 'POST', body: { reason } }),
  );
  return (
    <Dialog title={`Cancel ${allocation.number}?`} onClose={onClose} busy={save.isPending}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setChecked(true);
          if (!reason.trim()) return;
          save.mutate(undefined, {
            onSuccess: () => {
              toast(`${allocation.number} cancelled; the stock is back in the shop`);
              onClose();
            },
          });
        }}
      >
        <ErrorAlert error={save.error} />
        <p className="text-sm">
          {plural(allocation.totalUnits, 'unit')} will go back from {allocation.employee.fullName}{' '}
          to the shop. The allocation stays in the list, marked as cancelled.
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
            Cancel allocation
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
