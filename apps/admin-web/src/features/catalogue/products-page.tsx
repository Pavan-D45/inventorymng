import type { CategoryDto, Paginated, ProductDto } from '@em/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useDeferredValue, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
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
  Pager,
  Panel,
  SelectField,
  Table,
  Tag,
  TextField,
} from '../../components/ui';
import { api } from '../../lib/api';
import { formatMoney, formatNumber } from '../../lib/format';
import { useGet, useList, useSave } from '../../lib/queries';
import { AddStockDialog } from '../stock/add-stock-dialog';

const noFilters = { q: '', categoryId: '', status: 'ACTIVE', lowStock: false };

export function ProductsPage() {
  // The dashboard's "See all" opens this page with ?low=1.
  const [params] = useSearchParams();
  const [filters, setFilters] = useState({ ...noFilters, lowStock: params.get('low') === '1' });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<ProductDto | 'new' | null>(null);
  const [addingStock, setAddingStock] = useState(false);
  const q = useDeferredValue(filters.q.trim());
  const categories = useGet<{ items: CategoryDto[] }>('/categories');
  const query = useList<Paginated<ProductDto>>('/products', {
    q,
    categoryId: filters.categoryId,
    status: filters.status,
    lowStock: filters.lowStock || undefined,
    page,
  });
  const change = (part: Partial<typeof noFilters>) => {
    setFilters({ ...filters, ...part });
    setPage(1);
  };
  const filtered = q !== '' || filters.categoryId !== '' || filters.lowStock;

  return (
    <>
      <PageHeader title="Products">
        <Button look="secondary" onClick={() => setEditing('new')}>
          Add product
        </Button>
        <Button onClick={() => setAddingStock(true)}>Add stock</Button>
      </PageHeader>
      <Panel>
        <div className="grid items-end gap-3 border-b border-line p-4 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <TextField
            label="Search by name"
            type="search"
            value={filters.q}
            onChange={(e) => change({ q: e.target.value })}
          />
          <SelectField
            label="Category"
            value={filters.categoryId}
            onChange={(e) => change({ categoryId: e.target.value })}
          >
            <option value="">All</option>
            {categories.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Status"
            value={filters.status}
            onChange={(e) => change({ status: e.target.value })}
          >
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="">All</option>
          </SelectField>
          <label className="flex min-h-10 items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-brand"
              checked={filters.lowStock}
              onChange={(e) => change({ lowStock: e.target.checked })}
            />
            Low stock only
          </label>
        </div>
        <Loaded query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <Empty>
                {filtered
                  ? 'No products match these filters.'
                  : 'No products yet. Add your first product.'}
              </Empty>
            ) : (
              <>
                <Table
                  caption="Products"
                  rows={data.items}
                  rowKey={(p) => p.id}
                  columns={[
                    {
                      header: 'Name',
                      cell: (p) => (
                        <span className="flex items-center gap-2">
                          {p.name} {p.status === 'INACTIVE' && <Tag>Inactive</Tag>}
                        </span>
                      ),
                    },
                    { header: 'Category', cell: (p) => p.category.name },
                    { header: 'Price', right: true, cell: (p) => formatMoney(p.price) },
                    {
                      header: 'In shop',
                      right: true,
                      cell: (p) => (
                        <span className="inline-flex items-center gap-2">
                          {p.isLowStock && <Tag tone="warn">Low</Tag>}
                          {formatNumber(p.shopStock)}
                        </span>
                      ),
                    },
                    {
                      header: 'With staff',
                      right: true,
                      cell: (p) => formatNumber(p.employeeStock),
                    },
                    {
                      header: 'Change',
                      right: true,
                      cell: (p) => (
                        <Button
                          look="quiet"
                          aria-label={`Edit ${p.name}`}
                          onClick={() => setEditing(p)}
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
      {addingStock && <AddStockDialog onClose={() => setAddingStock(false)} />}
      {editing && (
        <ProductDialog
          product={editing === 'new' ? null : editing}
          categories={categories.data?.items ?? []}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120, 'Use at most 120 characters'),
  categoryId: z.string().min(1, 'Choose a category'),
  price: z
    .string()
    .trim()
    .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter a price such as 14999 or 14999.50'),
  lowStockLevel: z
    .string()
    .trim()
    .regex(/^\d{1,6}$/, 'Enter a whole number, 0 or more'),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

function ProductDialog({
  product,
  categories,
  onClose,
}: {
  product: ProductDto | null;
  categories: CategoryDto[];
  onClose: () => void;
}) {
  const toast = useToast();
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      name: product?.name ?? '',
      categoryId: product?.category.id ?? '',
      price: product?.price ?? '',
      lowStockLevel: String(product?.lowStockLevel ?? 5),
      status: product?.status ?? 'ACTIVE',
    },
  });
  const { errors } = form.formState;
  const save = useSave(({ status, ...v }: z.infer<typeof schema>) => {
    const body = { ...v, lowStockLevel: Number(v.lowStockLevel) };
    return product
      ? api(`/products/${product.id}`, { method: 'PATCH', body: { ...body, status } })
      : api('/products', { method: 'POST', body });
  });
  const [deleting, setDeleting] = useState(false);
  const remove = useSave(() => api(`/products/${product?.id}`, { method: 'DELETE' }));
  const confirmDelete = () =>
    remove.mutate(undefined, {
      onSuccess: () => {
        toast('Product deleted');
        onClose();
      },
    });
  const submit = form.handleSubmit((v) =>
    save.mutate(v, {
      onSuccess: () => {
        toast(product ? 'Product saved' : 'Product added. Use "Add stock" to enter its quantity.');
        onClose();
      },
    }),
  );
  if (product && deleting) {
    return (
      <Dialog
        key="delete"
        title={`Delete ${product.name}?`}
        onClose={onClose}
        busy={remove.isPending}
      >
        <div className="space-y-4">
          <ErrorAlert error={remove.error} />
          <p className="text-sm">
            For a product added by mistake. It cannot be undone, and it is refused if the product
            ever had stock; make it inactive instead.
          </p>
        </div>
        <DialogButtons>
          <Button look="secondary" onClick={() => setDeleting(false)} disabled={remove.isPending}>
            Go back
          </Button>
          <Button look="danger" onClick={confirmDelete} busy={remove.isPending}>
            Delete product
          </Button>
        </DialogButtons>
      </Dialog>
    );
  }
  return (
    <Dialog
      key="edit"
      title={product ? 'Edit product' : 'Add product'}
      onClose={onClose}
      busy={save.isPending}
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <ErrorAlert error={save.error} />
        <TextField label="Name" autoFocus error={errors.name?.message} {...form.register('name')} />
        <SelectField
          label="Category"
          error={errors.categoryId?.message}
          {...form.register('categoryId')}
        >
          <option value="">Choose…</option>
          {categories
            .filter((c) => c.isActive || c.id === product?.category.id)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </SelectField>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Price (₹)"
            inputMode="decimal"
            error={errors.price?.message}
            {...form.register('price')}
          />
          <TextField
            label="Low-stock level"
            inputMode="numeric"
            hint="Warn at or below this number"
            error={errors.lowStockLevel?.message}
            {...form.register('lowStockLevel')}
          />
        </div>
        {product && (
          <SelectField label="Status" {...form.register('status')}>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </SelectField>
        )}
        <DialogButtons>
          {product && (
            <Button
              look="quiet"
              className="mr-auto"
              onClick={() => setDeleting(true)}
              disabled={save.isPending}
            >
              Delete…
            </Button>
          )}
          <Button look="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {product ? 'Save changes' : 'Add product'}
          </Button>
        </DialogButtons>
      </form>
    </Dialog>
  );
}
