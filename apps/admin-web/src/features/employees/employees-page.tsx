import type { EmployeeDto, Paginated } from '@em/shared';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import {
  Button,
  Empty,
  Loaded,
  PageHeader,
  Pager,
  Panel,
  SelectField,
  Table,
  Tag,
  TextField,
} from '../../components/ui';
import { formatNumber } from '../../lib/format';
import { useList } from '../../lib/queries';
import { EmployeeDialog, LoginDialog } from './employee-dialogs';

type Open =
  { kind: 'edit'; employee: EmployeeDto | null } | { kind: 'login'; employee: EmployeeDto };

export function EmployeesPage() {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Open | null>(null);
  const q = useDeferredValue(text.trim());
  const query = useList<Paginated<EmployeeDto>>('/employees', { q, status, page });

  return (
    <>
      <PageHeader title="Employees">
        <Button onClick={() => setOpen({ kind: 'edit', employee: null })}>Add employee</Button>
      </PageHeader>
      <Panel>
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-[2fr_1fr]">
          <TextField
            label="Search by name, code or phone"
            type="search"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="">All</option>
          </SelectField>
        </div>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>
                {q
                  ? 'No employee matches this search.'
                  : 'No employees here yet. Add the first one.'}
              </Empty>
            ) : (
              <>
                <Table
                  caption="Employees"
                  rows={data.items}
                  rowKey={(e) => e.id}
                  columns={[
                    { header: 'Code', cell: (e) => e.code },
                    {
                      header: 'Name',
                      cell: (e) => (
                        <span className="flex items-center gap-2">
                          <Link
                            to={`/employees/${e.id}`}
                            className="font-medium text-brand hover:underline"
                          >
                            {e.fullName}
                          </Link>{' '}
                          {e.status === 'INACTIVE' && <Tag>Inactive</Tag>}
                        </span>
                      ),
                    },
                    { header: 'Phone', cell: (e) => e.phone },
                    { header: 'Units held', right: true, cell: (e) => formatNumber(e.unitsHeld) },
                    {
                      header: 'Login',
                      cell: (e) => (
                        <Button
                          look="quiet"
                          disabled={e.status === 'INACTIVE'}
                          onClick={() => setOpen({ kind: 'login', employee: e })}
                          aria-label={
                            e.login
                              ? `Reset password of ${e.fullName}`
                              : `Create login for ${e.fullName}`
                          }
                        >
                          {e.login ? `${e.login} (reset)` : 'Create login'}
                        </Button>
                      ),
                    },
                    {
                      header: 'Change',
                      right: true,
                      cell: (e) => (
                        <Button
                          look="quiet"
                          aria-label={`Edit ${e.fullName}`}
                          onClick={() => setOpen({ kind: 'edit', employee: e })}
                        >
                          Edit
                        </Button>
                      ),
                    },
                  ]}
                />
                <Pager {...data} onPage={setPage} />
              </>
            )
          }
        </Loaded>
      </Panel>
      {open?.kind === 'edit' && (
        <EmployeeDialog employee={open.employee} onClose={() => setOpen(null)} />
      )}
      {open?.kind === 'login' && (
        <LoginDialog employee={open.employee} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
