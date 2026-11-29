import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, Plus } from 'lucide-react';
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
        <Empty>
          Hali ombor yo‘q. Birinchi omborni qo‘shing (masalan: “Asosiy ombor”, kod MAIN).
        </Empty>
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
        <Button disabled={!f.code || !f.name || save.isPending} onClick={() => save.mutate()}>
          Saqlash
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kod *">
          <TextInput
            value={f.code}
            onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })}
            placeholder="MAIN"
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
