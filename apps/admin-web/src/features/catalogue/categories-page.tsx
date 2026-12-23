import type { CategoryDto } from '@em/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useToast } from '../../components/toast';
import {
  Button,
  Dialog,
  DialogButtons,
  Empty,
  ErrorAlert,
  Loaded,
  PageHeader,
  Panel,
  SelectField,
  Table,
  Tag,
  TextField,
} from '../../components/ui';
import { api } from '../../lib/api';
import { useGet, useSave } from '../../lib/queries';

export function CategoriesPage() {
  const query = useGet<{ items: CategoryDto[] }>('/categories');
  const [editing, setEditing] = useState<CategoryDto | 'new' | null>(null);
  return (
    <>
      <PageHeader title="Categories">
        <Button onClick={() => setEditing('new')}>Add category</Button>
      </PageHeader>
      <Panel>
        <Loaded query={query}>
          {({ items }) =>
            items.length === 0 ? (
              <Empty>No categories yet. Add the first one, then add products to it.</Empty>
            ) : (
              <Table
                caption="Categories"
                rows={items}
                rowKey={(c) => c.id}
                columns={[
                  { header: 'Name', cell: (c) => c.name },
                  { header: 'Active products', right: true, cell: (c) => c.activeProductCount },
                  {
                    header: 'Status',
                    cell: (c) => (c.isActive ? <Tag tone="good">Active</Tag> : <Tag>Inactive</Tag>),
                  },
                  {
                    header: 'Change',
                    right: true,
                    cell: (c) => (
                      <Button
                        look="quiet"
                        aria-label={`Edit ${c.name}`}
                        onClick={() => setEditing(c)}
                      >
                        Edit
                      </Button>
                    ),
                  },
                ]}
              />
            )
          }
        </Loaded>
      </Panel>
      {editing && (
        <CategoryDialog
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(80, 'Use at most 80 characters'),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

function CategoryDialog({
  category,
  onClose,
}: {
  category: CategoryDto | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: category?.name ?? '',
      status: category?.isActive === false ? ('INACTIVE' as const) : ('ACTIVE' as const),
    },
  });
  const save = useSave((v: z.infer<typeof schema>) =>
    category
      ? api(`/categories/${category.id}`, {
          method: 'PATCH',
          body: { name: v.name, isActive: v.status === 'ACTIVE' },
        })
      : api('/categories', { method: 'POST', body: { name: v.name } }),
  );
  const submit = form.handleSubmit((v) =>
    save.mutate(v, {
      onSuccess: () => {
        toast(category ? 'Category saved' : 'Category added');
        onClose();
      },
    }),
  );
  return (
    <Dialog
      title={category ? 'Edit category' : 'Add category'}
      onClose={onClose}
      busy={save.isPending}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={save.error} />
        <TextField
          label="Name"
          autoFocus
          error={form.formState.errors.name?.message}
          {...form.register('name')}
        />
        {category && (
          <SelectField label="Status" {...form.register('status')}>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </SelectField>
        )}
        <DialogButtons>
          <Button look="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {category ? 'Save changes' : 'Add category'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
