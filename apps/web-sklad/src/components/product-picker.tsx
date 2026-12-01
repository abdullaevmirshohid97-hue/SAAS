import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScanBarcode, Search } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@clary/ui-web';

import { http, type Paged, type Product, type Row } from '../lib/api';
import { fmt, qty, unit } from '../lib/format';
import { useScanner } from '../lib/scanner/use-scanner';
import { CameraButton } from './camera-scan';
import { Thumb } from './media';

export type Picked = {
  product: Product;
  /** Qadoq (ena) kodi skanerlansa — quti/blok; sale_price — quti narxi (bo'lsa) */
  unit: { name: string; factor: number; sale_price?: number | null } | null;
  lot: { lot_id: string; lot_no: string; expiry_date: string | null } | null;
  scan?: { expiry: string | null; batch: string | null; serial?: string | null };
  /** Markirovka (DataMatrix) kodi: raw — skanerdan kelgan satr, status — reestrdagi holati */
  marking?: { raw: string; code: string; status: string } | null;
};

/** Bo'shliqsiz, ichida 6+ raqam ketma-ket — shtrix-kod/GS1/markirovka (mahsulot nomi emas). */
export function looksLikeCode(t: string): boolean {
  return /^\d{6,}$/.test(t) || t.includes('\u001d') || (/^\S{8,}$/.test(t) && /\d{6,}/.test(t));
}

/** Skaner/qo'lda kiritilgan kod → mahsulot (shtrix-kod, qadoq kodi, GS1, SKU). */
export async function lookupCode(code: string, warehouseId?: string): Promise<Picked | null> {
  try {
    const r = await http.get<{
      product: Product;
      unit: Picked['unit'];
      lot: Picked['lot'];
      scan: Picked['scan'];
      marking: { code: string; status: string } | null;
    }>('/products/lookup', { code, warehouse_id: warehouseId });
    return {
      product: r.product,
      unit: r.unit,
      lot: r.lot,
      scan: r.scan,
      marking: r.marking
        ? { raw: code.trim(), code: r.marking.code, status: r.marking.status }
        : null,
    };
  } catch (e) {
    toast.error((e as Error).message);
    return null;
  }
}

/**
 * Mahsulot tanlash: nom/SKU bo'yicha qidiruv + USB/Bluetooth skaner (fokus qayerda
 * bo'lishidan qat'i nazar, raskladkaga bog'liq emas) + kamera.
 */
export function ProductPicker({
  onPick,
  warehouseId,
  placeholder = 'Mahsulot: nomi, SKU yoki shtrix-kod (skaner)…',
  autoFocus,
  scanPriority = 0,
  showStock = true,
  inputRef,
  className,
}: {
  onPick: (p: Picked) => void;
  warehouseId?: string;
  placeholder?: string;
  autoFocus?: boolean;
  scanPriority?: number;
  showStock?: boolean;
  inputRef?: React.RefObject<HTMLInputElement>;
  className?: string;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const local = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? local;
  const term = q.trim();
  const found = useQuery({
    queryKey: ['products', 'pick', term, warehouseId],
    queryFn: () =>
      http.get<Paged<Product>>('/products', { q: term, warehouse_id: warehouseId, limit: 20 }),
    enabled: term.length >= 2,
  });
  const items = found.data?.items ?? [];
  useEffect(() => setHi(0), [term]);

  const pickCode = async (code: string) => {
    const r = await lookupCode(code, warehouseId);
    if (r) {
      onPick(r);
      setQ('');
      setOpen(false);
    }
  };
  useScanner((e) => void pickCode(e.raw), { priority: scanPriority });

  const choose = (p: Product) => {
    onPick({ product: p, unit: null, lot: null });
    setQ('');
    setOpen(false);
    ref.current?.focus();
  };

  return (
    <div className={cn('relative flex gap-2', className)}>
      <div className="relative flex-1">
        <Search className="text-muted-foreground absolute left-2.5 top-2.5 h-4 w-4" />
        <input
          ref={ref}
          autoFocus={autoFocus}
          value={q}
          placeholder={placeholder}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setHi((h) => Math.min(h + 1, Math.max(0, items.length - 1)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setHi((h) => Math.max(0, h - 1));
            } else if (e.key === 'Enter' && term) {
              e.preventDefault();
              // Kodga o'xshasa (shtrix-kod, quti kodi, DataMatrix markirovka) — ro'yxatdan
              // tanlanmaydi: kod sifatida qidiriladi (aks holda markirovka kodi yo'qoladi).
              if (items[hi] && !looksLikeCode(term)) choose(items[hi]!);
              else void pickCode(term);
            } else if (e.key === 'Escape') {
              setQ('');
              setOpen(false);
            }
          }}
          className="bg-background focus:ring-ring h-10 w-full rounded-md border pl-8 pr-9 text-sm focus:outline-none focus:ring-2"
        />
        <ScanBarcode className="text-muted-foreground absolute right-2.5 top-3 h-4 w-4" />
        {open && term.length >= 2 && (
          <div className="bg-background absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md border shadow-lg">
            {found.isLoading ? (
              <div className="text-muted-foreground p-3 text-sm">Qidirilmoqda…</div>
            ) : items.length === 0 ? (
              <div className="text-muted-foreground p-3 text-sm">
                Topilmadi. Enter — kod sifatida qidirish.
              </div>
            ) : (
              items.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(p)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm',
                    i === hi ? 'bg-muted' : 'hover:bg-muted/60',
                  )}
                >
                  <Thumb image={p.image} size={36} alt={p.name} zoom={false} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="text-muted-foreground text-xs">
                      {p.sku}
                      {p.barcode ? ` · ${p.barcode}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs">
                    <span className="block font-semibold">{fmt(p.sale_price)}</span>
                    {showStock ? (
                      <span
                        className={Number(p.available) > 0 ? 'text-emerald-600' : 'text-rose-600'}
                      >
                        {qty(p.available)} {unit(p.base_unit)}
                      </span>
                    ) : null}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
      <CameraButton onResult={(c) => void pickCode(c)} className="h-10 w-10" />
    </div>
  );
}

/** Kontragent (xaridor/yetkazib beruvchi) tanlash — qidiruv bilan. */
export function PartySelect({
  type,
  value,
  onChange,
  placeholder,
  allowEmpty = true,
}: {
  type: 'customer' | 'supplier';
  value: string | null;
  onChange: (id: string | null, row?: Row) => void;
  placeholder?: string;
  allowEmpty?: boolean;
}) {
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: [type === 'customer' ? 'customers' : 'suppliers', 'select', q],
    queryFn: () =>
      http.get<Paged>(`/${type === 'customer' ? 'customers' : 'suppliers'}`, {
        q: q || undefined,
        limit: 50,
      }),
  });
  const items = list.data?.items ?? [];
  const current = items.find((x) => x.id === value);
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <input
        value={open ? q : (current?.name ?? (value ? '…' : ''))}
        placeholder={
          placeholder ?? (type === 'customer' ? 'Xaridor (bo‘sh — chakana)' : 'Yetkazib beruvchi')
        }
        onFocus={() => {
          setOpen(true);
          setQ('');
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)}
        className="bg-background h-9 w-full rounded-md border px-3 text-sm"
      />
      {open && (
        <div className="bg-background absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-md border shadow-lg">
          {allowEmpty && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              className="hover:bg-muted w-full px-3 py-2 text-left text-sm italic"
            >
              {type === 'customer' ? 'Chakana xaridor' : '— tanlanmagan —'}
            </button>
          )}
          {items.map((x) => (
            <button
              key={x.id}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(x.id, x);
                setOpen(false);
              }}
              className="hover:bg-muted flex w-full justify-between gap-2 px-3 py-2 text-left text-sm"
            >
              <span className="truncate">
                {x.name}
                {x.phone ? (
                  <span className="text-muted-foreground text-xs"> · {x.phone}</span>
                ) : null}
              </span>
              {Number(x.balance) !== 0 ? (
                <span
                  className={cn(
                    'shrink-0 text-xs tabular-nums',
                    Number(x.balance) > 0 ? 'text-rose-600' : 'text-emerald-600',
                  )}
                >
                  {fmt(x.balance)}
                </span>
              ) : null}
            </button>
          ))}
          {!items.length && <div className="text-muted-foreground p-3 text-sm">Topilmadi</div>}
        </div>
      )}
    </div>
  );
}
