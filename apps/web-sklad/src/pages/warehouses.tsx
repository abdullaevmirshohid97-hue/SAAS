import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Grid3x3, Pencil, Plus } from 'lucide-react';
import { Badge, Button, Card, CardContent, cn } from '@clary/ui-web';

import { Empty, Field, Loading, Modal, PageHeader, Select, TextInput } from '../components/ui';
import { http, type Row } from '../lib/api';
import { useApp, useWarehouses } from '../lib/ctx';
import { dt, fmt, qty, WH_KIND } from '../lib/format';

/** Omborlar (Oracle: organizations / subinventories): turi, mas'ul, qiymat, faol/arxiv. */
export default function WarehousesPage() {
  const { can } = useApp();
  const whs = useWarehouses(true);
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const [shelves, setShelves] = useState<Row | null>(null);
  return (
    <div className="space-y-3">
      <PageHeader
        title="Omborlar"
        actions={
          can('warehouses.manage') ? (
            <Button onClick={() => setEdit('new')}>
              <Plus className="h-4 w-4" /> Ombor
            </Button>
          ) : null
        }
      />
      {whs.isLoading ? (
        <Loading />
      ) : whs.list.length === 0 ? (
        <Empty>Hali ombor yo‘q. Birinchi omborni qo‘shing (masalan: “Asosiy ombor”).</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {whs.list.map((w) => (
            <Card key={w.id} className={cn(!w.is_active && 'opacity-60')}>
              <CardContent className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{w.name}</div>
                    <div className="text-muted-foreground text-xs">
                      {w.code} · {WH_KIND[w.kind] ?? w.kind}
                      {!w.is_active ? ' · arxiv' : ''}
                    </div>
                  </div>
                  {can('warehouses.manage') && (
                    <Button size="icon" variant="ghost" onClick={() => setEdit(w)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                </div>
                {w.address && <div className="text-sm">{w.address}</div>}
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div>
                    <div className="text-muted-foreground text-xs">Pozitsiya</div>
                    <b>{w.sku_count}</b>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-xs">Miqdor</div>
                    <b>{qty(w.qty)}</b>
                  </div>
                  {w.stock_value !== undefined && (
                    <div>
                      <div className="text-muted-foreground text-xs">Qiymat</div>
                      <b>{fmt(w.stock_value)}</b>
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Button size="sm" variant="outline" onClick={() => setShelves(w)}>
                    <Grid3x3 className="h-4 w-4" /> Polkalar · {w.location_count ?? 0}
                  </Button>
                </div>
                <div className="text-muted-foreground flex flex-wrap gap-2 text-xs">
                  {w.responsible_name && (
                    <Badge variant="outline">Mas’ul: {w.responsible_name}</Badge>
                  )}
                  {w.last_movement_at && <span>Oxirgi harakat: {dt(w.last_movement_at)}</span>}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {edit && <WarehouseDialog w={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {shelves && <ShelvesDialog w={shelves} onClose={() => setShelves(null)} />}
    </div>
  );
}

function WarehouseDialog({ w, onClose }: { w: Row | null; onClose: () => void }) {
  const qc = useQueryClient();
  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => http.get<Row[]>('/users'),
    retry: false,
  });
  const [f, setF] = useState({
    code: w?.code ?? '',
    name: w?.name ?? '',
    address: w?.address ?? '',
    kind: w?.kind ?? 'main',
    responsible_user_id: w?.responsible_user_id ?? '',
    note: w?.note ?? '',
    is_active: w?.is_active ?? true,
  });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...f,
        // Kod bo'sh bo'lsa server nomdan yasaydi (ASOSIY-OMBOR)
        code: f.code || undefined,
        address: f.address || null,
        note: f.note || null,
        responsible_user_id: f.responsible_user_id || null,
      };
      return w ? http.patch(`/warehouses/${w.id}`, body) : http.post('/warehouses', body);
    },
    onSuccess: () => {
      toast.success('Saqlandi');
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={w ? w.name : 'Yangi ombor'}
      footer={
        <Button disabled={!f.name || save.isPending} onClick={() => save.mutate()}>
          Saqlash
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kod">
          <TextInput
            value={f.code}
            onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })}
            placeholder="bo‘sh — nomdan avtomatik"
          />
        </Field>
        <Field label="Nomi *">
          <TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Turi">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            {Object.entries(WH_KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Mas’ul xodim">
          <Select
            value={f.responsible_user_id}
            onChange={(e) => setF({ ...f, responsible_user_id: e.target.value })}
          >
            <option value="">—</option>
            {(users.data ?? []).map((u) => (
              <option key={u.user_id} value={u.user_id}>
                {u.full_name ?? u.email}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Manzil" className="sm:col-span-2">
          <TextInput value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        </Field>
        <Field label="Izoh" className="sm:col-span-2">
          <TextInput value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.is_active}
            onChange={(e) => setF({ ...f, is_active: e.target.checked })}
          />{' '}
          Faol (qoldiq bo‘lsa arxivlanmaydi)
        </label>
      </div>
    </Modal>
  );
}

/** Polka diapazoni: "A1-A12" → A1…A12, "B01-B05" → nol bilan; diapazonsiz — bitta kod. */
function expandRange(input: string): string[] {
  const t = input.trim().toUpperCase();
  const m = /^([A-Z\u0400-\u04FF]*[-./]?)(\d+)\s*[-–—]\s*\1?(\d+)$/.exec(t);
  if (!m) return t ? [t] : [];
  const prefix = m[1] ?? '';
  const from = Number(m[2]);
  const to = Number(m[3]);
  if (!(to >= from) || to - from > 499) return [];
  const width = m[2]!.length > 1 && m[2]!.startsWith('0') ? m[2]!.length : 0;
  const out: string[] = [];
  for (let n = from; n <= to; n++)
    out.push(`${prefix}${width ? String(n).padStart(width, '0') : n}`);
  return out;
}

/** Omborning polkalari (joylar): A1, A2 … — kirim/inventarizatsiyada tovar joyi. */
function ShelvesDialog({ w, onClose }: { w: Row; onClose: () => void }) {
  const qc = useQueryClient();
  const { can } = useApp();
  const list = useQuery({
    queryKey: ['locations', w.id],
    queryFn: () => http.get<Row[]>(`/warehouses/${w.id}/locations`),
  });
  const [text, setText] = useState('');
  const codes = expandRange(text);
  const have = new Set((list.data ?? []).map((l) => String(l.code).toUpperCase()));
  const fresh = codes.filter((x) => !have.has(x));
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['locations', w.id] });
    void qc.invalidateQueries({ queryKey: ['warehouses'] });
  };
  const add = useMutation({
    mutationFn: () =>
      http.post<{ created: number }>(`/warehouses/${w.id}/locations`, { codes: fresh }),
    onSuccess: (r) => {
      toast.success(`${r.created} ta polka qo‘shildi`);
      setText('');
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const patch = useMutation({
    mutationFn: (x: { id: string; body: Record<string, unknown> }) =>
      http.patch(`/locations/${x.id}`, x.body),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const active = (list.data ?? []).filter((l) => l.is_active);
  const archived = (list.data ?? []).filter((l) => !l.is_active);
  const manage = can('warehouses.manage');
  return (
    <Modal open onClose={onClose} title={`${w.name} — polkalar`}>
      <div className="space-y-4">
        <p className="text-muted-foreground text-sm">
          Polka — tovar turgan aniq joy (A1, A2 …). Kirimda tovar qaysi polkaga qo‘yilgani
          belgilanadi, mahsulot kartasida ko‘rinadi, inventarizatsiyani polka bo‘yicha o‘tkazish
          mumkin.
        </p>
        {(manage || can('docs.receipt')) && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Kod yoki diapazon" className="min-w-[220px] flex-1">
              <TextInput
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="A7  yoki  A1-A12"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && fresh.length) add.mutate();
                }}
              />
            </Field>
            <Button disabled={!fresh.length || add.isPending} onClick={() => add.mutate()}>
              <Plus className="h-4 w-4" /> Qo‘shish{fresh.length ? ` (${fresh.length})` : ''}
            </Button>
          </div>
        )}
        {list.isLoading ? (
          <Loading />
        ) : active.length === 0 ? (
          <Empty>Polka yo‘q — yuqorida “A1-A10” kabi diapazon kiriting.</Empty>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {active.map((l) => (
              <div key={l.id} className="rounded-md border p-2">
                <div className="font-semibold">{l.code}</div>
                <div className="text-muted-foreground text-xs">{l.product_count} tovar</div>
                {manage && (
                  <div className="mt-1 flex gap-2 text-xs">
                    <button
                      className="text-primary hover:underline"
                      onClick={() => {
                        const code = window.prompt('Polka kodi', String(l.code));
                        if (code && code.trim())
                          patch.mutate({ id: l.id, body: { code: code.trim().toUpperCase() } });
                      }}
                    >
                      nomi
                    </button>
                    <button
                      className="text-destructive hover:underline"
                      onClick={() => {
                        if (window.confirm(`${l.code} polkasini arxivga olasizmi?`))
                          patch.mutate({ id: l.id, body: { is_active: false } });
                      }}
                    >
                      arxiv
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {archived.length > 0 && (
          <div className="text-muted-foreground text-xs">
            Arxivda: {archived.map((l) => l.code).join(', ')}
          </div>
        )}
      </div>
    </Modal>
  );
}
