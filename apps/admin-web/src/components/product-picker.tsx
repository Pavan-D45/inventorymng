/**
 * Search box that adds a product to a list of lines. Works with the keyboard:
 * type, arrow down/up, Enter. Searches on the server, so 2,000 products are
 * no problem.
 */
import type { Paginated, ProductDto } from '@em/shared';
import { useDeferredValue, useId, useState } from 'react';
import { formatNumber } from '../lib/format';
import { useList } from '../lib/queries';
import { inputClass } from './ui';

export function ProductPicker({
  label = 'Add a product',
  inDialog = false,
  chosen,
  onPick,
}: {
  label?: string;
  /** A dialog would cut off a floating list, so there the list takes up room instead. */
  inDialog?: boolean;
  /** Products already on the list; they are not offered again. */
  chosen: string[];
  onPick: (product: ProductDto) => void;
}) {
  const id = useId();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = useDeferredValue(text.trim());
  const { data } = useList<Paginated<ProductDto>>('/products', {
    q,
    status: 'ACTIVE',
    pageSize: 20,
  });
  const options = (data?.items ?? []).filter((p) => !chosen.includes(p.id));

  const pick = (product: ProductDto | undefined) => {
    if (!product) return;
    onPick(product);
    setText('');
    setActive(0);
    setOpen(false);
  };

  return (
    <div className={inDialog ? '' : 'relative max-w-md'}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="Type a product name"
        className={inputClass}
        value={text}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            const step = e.key === 'ArrowDown' ? 1 : -1;
            setActive((a) => Math.min(Math.max(a + step, 0), Math.max(options.length - 1, 0)));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (open) pick(options[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {open && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Products"
          className={`mt-1 w-full overflow-y-auto rounded-md border border-line bg-white py-1 ${inDialog ? 'max-h-48' : 'absolute z-10 max-h-72 shadow-lg'}`}
        >
          {options.length === 0 && (
            <li className="px-3 py-2 text-sm text-muted">
              {data ? 'No other product matches' : 'Searching…'}
            </li>
          )}
          {options.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, not click: click would come after the box loses focus and closes.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer justify-between gap-4 px-3 py-2 text-sm ${i === active ? 'bg-brand-soft' : ''}`}
            >
              <span>{p.name}</span>
              <span className="whitespace-nowrap text-muted">
                {formatNumber(p.shopStock)} in shop
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
