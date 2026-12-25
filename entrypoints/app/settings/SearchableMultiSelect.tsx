import { useEffect, useRef, useState } from 'react';

interface Props {
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}

export default function SearchableMultiSelect({ options, value, onChange, placeholder }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const selectedLower = new Set(value.map((v) => v.toLowerCase()));
  const q = query.trim().toLowerCase();
  const filtered = options.filter((o) => !q || o.toLowerCase().includes(q));
  const exactMatch = options.some((o) => o.toLowerCase() === q);
  const canAddCustom = q.length > 0 && !exactMatch && !selectedLower.has(q);

  function toggle(option: string) {
    const exists = value.some((v) => v.toLowerCase() === option.toLowerCase());
    onChange(exists ? value.filter((v) => v.toLowerCase() !== option.toLowerCase()) : [...value, option]);
  }

  function addCustom() {
    const name = query.trim();
    if (!name) return;
    if (!selectedLower.has(name.toLowerCase())) onChange([...value, name]);
    setQuery('');
  }

  return (
    <div ref={rootRef} className="relative">
      <div
        onClick={() => setOpen(true)}
        className="flex min-h-[38px] cursor-text flex-wrap items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1"
      >
        {value.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs text-blue-800">
            {v}
            <button
              type="button"
              aria-label={`Hapus ${v}`}
              onClick={(e) => {
                e.stopPropagation();
                toggle(v);
              }}
              className="text-blue-500 hover:text-blue-800"
            >
              ✕
            </button>
          </span>
        ))}
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (filtered.length === 1) toggle(filtered[0]!);
              else if (canAddCustom) addCustom();
              else if (filtered.length > 0) toggle(filtered[0]!);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={value.length ? 'Tambah negara...' : (placeholder ?? 'Cari negara...')}
          className="min-w-[120px] flex-1 bg-transparent px-1 py-1 text-sm outline-none"
        />
      </div>

      {open && (
        <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {filtered.map((option) => {
            const checked = selectedLower.has(option.toLowerCase());
            return (
              <button
                key={option}
                type="button"
                onClick={() => {
                  toggle(option);
                  setQuery('');
                }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-100 ${
                  checked ? 'bg-blue-50 font-medium text-blue-800' : 'text-slate-700'
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] ${
                    checked ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white'
                  }`}
                >
                  {checked ? '✓' : ''}
                </span>
                {option}
              </button>
            );
          })}
          {canAddCustom && (
            <button
              type="button"
              onClick={addCustom}
              className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100"
            >
              + Tambahkan "{query.trim()}"
            </button>
          )}
          {filtered.length === 0 && !canAddCustom && (
            <p className="px-3 py-2 text-xs text-slate-500">Tidak ada yang cocok.</p>
          )}
        </div>
      )}
    </div>
  );
}
