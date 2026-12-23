/** Everything about one employee on one page (US-14). */
import type {
  AllocationSummaryDto,
  EmployeeProfileDto,
  HeldStockItemDto,
  Paginated,
  ReturnSummaryDto,
} from '@em/shared';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import {
  Button,
  buttonClass,
  Empty,
  Loaded,
  PageHeader,
  Pager,
  Panel,
  Table,
  Tag,
} from '../../components/ui';
import { formatDate, formatDateTime, formatMoney, formatNumber, plural } from '../../lib/format';
import { useGet, useList } from '../../lib/queries';
import { AllocationsTable } from '../allocations/allocations-page';
import { ReturnsTable } from '../returns/returns-page';
import { EmployeeDialog, LoginDialog } from './employee-dialogs';

export function EmployeePage() {
  const { id = '' } = useParams();
  const query = useGet<EmployeeProfileDto>(`/employees/${id}`);
  return (
    <>
      <Link to="/employees" className="text-sm font-medium text-brand hover:underline">
        All employees
      </Link>
      <Loaded query={query}>{(e) => <Profile key={e.id} employee={e} />}</Loaded>
    </>
  );
}

function Profile({ employee: e }: { employee: EmployeeProfileDto }) {
  const [open, setOpen] = useState<'edit' | 'login' | null>(null);
  const login = e.loginInfo;
  return (
    <>
      <PageHeader title={e.fullName}>
        <Button look="secondary" onClick={() => setOpen('edit')}>
          Edit
        </Button>
        <Button
          look="secondary"
          onClick={() => setOpen('login')}
          disabled={e.status === 'INACTIVE'}
        >
          {login ? 'Reset password' : 'Create login'}
        </Button>
        {e.unitsHeld > 0 && (
          <Link to={`/returns/new/${e.id}`} className={buttonClass()}>
            Record return
          </Link>
        )}
      </PageHeader>
      <Panel className="mb-8 p-4">
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Detail name="Code">
            {e.code} {e.status === 'INACTIVE' && <Tag>Inactive</Tag>}
          </Detail>
          <Detail name="Phone">{e.phone}</Detail>
          <Detail name="Email">{e.email ?? 'Not recorded'}</Detail>
          <Detail name="Address">{e.address ?? 'Not recorded'}</Detail>
          <Detail name="Joined">{formatDate(e.joinedOn)}</Detail>
          <Detail name="Login">
            {e.login ?? 'None yet'} {login?.mustChangePassword && <Tag tone="warn">Temporary</Tag>}
          </Detail>
          <Detail name="Last login">
            {login?.lastLoginAt ? formatDateTime(login.lastLoginAt) : 'Never'}
          </Detail>
        </dl>
      </Panel>
      <HeldStock employee={e} />
      <History employeeId={e.id} />
      {open === 'edit' && <EmployeeDialog employee={e} onClose={() => setOpen(null)} />}
      {open === 'login' && <LoginDialog employee={e} onClose={() => setOpen(null)} />}
    </>
  );
}

const Detail = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-muted">{name}</dt>
    <dd className="font-medium break-words">{children}</dd>
  </div>
);

function HeldStock({ employee: e }: { employee: EmployeeProfileDto }) {
  const query = useGet<{ items: HeldStockItemDto[] }>(`/employees/${e.id}/stock`);
  return (
    <>
      <h2 className="mb-2 font-semibold">Holds now</h2>
      <Panel className="mb-8">
        <Loaded query={query}>
          {({ items }) =>
            items.length === 0 ? (
              <Empty>{e.fullName} holds no stock.</Empty>
            ) : (
              <Table
                caption="Holds now"
                rows={items}
                rowKey={(i) => i.productId}
                columns={[
                  { header: 'Product', cell: (i) => i.name },
                  { header: 'Units', right: true, cell: (i) => formatNumber(i.quantity) },
                  {
                    header: 'Entered as sold',
                    right: true,
                    cell: (i) => formatNumber(i.enteredSold),
                  },
                  { header: 'Price', right: true, cell: (i) => formatMoney(i.price) },
                  { header: 'Value', right: true, cell: (i) => formatMoney(i.value) },
                ]}
                footer={
                  <tr className="text-right">
                    <td className="px-4 py-3 text-left">{plural(items.length, 'product')}</td>
                    <td className="px-4 py-3">{formatNumber(e.unitsHeld)}</td>
                    <td className="px-4 py-3">
                      {formatNumber(items.reduce((n, i) => n + i.enteredSold, 0))}
                    </td>
                    <td />
                    <td className="px-4 py-3">{formatMoney(e.valueHeld)}</td>
                  </tr>
                }
              />
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}

function History({ employeeId }: { employeeId: string }) {
  const [allocationPage, setAllocationPage] = useState(1);
  const [returnPage, setReturnPage] = useState(1);
  const allocations = useList<Paginated<AllocationSummaryDto>>('/allocations', {
    employeeId,
    page: allocationPage,
    pageSize: 10,
  });
  const returns = useList<Paginated<ReturnSummaryDto>>('/returns', {
    employeeId,
    page: returnPage,
    pageSize: 10,
  });
  return (
    <div className="grid items-start gap-8 xl:grid-cols-2">
      <div className="min-w-0">
        <h2 className="mb-2 font-semibold">Allocations</h2>
        <Panel>
          <Loaded query={allocations}>
            {(data) =>
              data.items.length === 0 ? (
                <Empty>Nothing allocated yet.</Empty>
              ) : (
                <>
                  <AllocationsTable rows={data.items} />
                  <Pager {...data} onPage={setAllocationPage} />
                </>
              )
            }
          </Loaded>
        </Panel>
      </div>
      <div className="min-w-0">
        <h2 className="mb-2 font-semibold">Returns</h2>
        <Panel>
          <Loaded query={returns}>
            {(data) =>
              data.items.length === 0 ? (
                <Empty>No returns yet.</Empty>
              ) : (
                <>
                  <ReturnsTable rows={data.items} />
                  <Pager {...data} onPage={setReturnPage} />
                </>
              )
            }
          </Loaded>
        </Panel>
      </div>
    </div>
  );
}
