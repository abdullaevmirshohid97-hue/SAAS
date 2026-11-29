import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertOctagon,
  Clock,
  MessageSquareText,
  PackageX,
  ShoppingBasket,
  Snail,
} from 'lucide-react';
import { Button, Card, CardContent, cn } from '@clary/ui-web';

import { Empty, Loading, NumInput, PageHeader, Select, Table, Td, Th } from '../components/ui';
import { http, type Row } from '../lib/api';
import { useApp, useWarehouses } from '../lib/ctx';
import { dateOnly, dt, fmt, parseNum, qty, unit } from '../lib/format';

type Tool = 'reorder' | 'digest' | 'expiring' | 'dead' | 'anomalies';

const TOOLS: Array<{
  id: Tool;
  title: string;
  desc: string;
  icon: typeof ShoppingBasket;
  perm: string;
}> = [
  {
    id: 'reorder',
    title: 'Nimani buyurtma qilay?',
    desc: 'Sotuv tezligi va min/max bo‘yicha taklif → kirim qoralamasi',
    icon: ShoppingBasket,
    perm: 'stock.view',
  },
  {
    id: 'digest',
    title: 'Bugungi xulosa',
    desc: 'Sotuv, foyda, qarzlar, ogohlantirishlar — Telegramga ham',
    icon: MessageSquareText,
    perm: 'dashboard.view',
  },
  {
    id: 'expiring',
    title: 'Muddati yaqinlar',
    desc: 'Partiyalar FEFO bo‘yicha: tez soting yoki hisobdan chiqaring',
    icon: Clock,
    perm: 'stock.view',
  },
  {
    id: 'dead',
    title: 'O‘lik tovar',
    desc: 'Uzoq harakatsiz qoldiq — pul muzlab yotibdi',
    icon: Snail,
    perm: 'stock.view',
  },
  {
    id: 'anomalies',
    title: 'Shubhali holatlar',
    desc: 'Tannarxdan past sotuv, narx sakrashi, kamomad, ko‘p storno',
    icon: AlertOctagon,
    perm: 'reports.view',
  },
];

/** Robot — tugmali aqlli yordamchi (chat emas): har tugma tahlil + tayyor amal. */
export default function RobotPage() {
  const { can } = useApp();
  const [tool, setTool] = useState<Tool>('reorder');
  return (
    <div className="space-y-3">
      <PageHeader
        title="Robot"
        subtitle="Tugmani bosing — tizim ma’lumotlarni tahlil qilib, nima qilish kerakligini aytadi."
      />
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {TOOLS.filter((t) => can(t.perm)).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTool(t.id)}
            className={cn(
              'bg-card hover:bg-muted/50 rounded-xl border p-4 text-left transition',
              tool === t.id && 'ring-primary ring-2',
            )}
          >
            <t.icon className="text-primary mb-2 h-5 w-5" />
            <div className="font-medium">{t.title}</div>
            <div className="text-muted-foreground text-xs">{t.desc}</div>
          </button>
        ))}
      </div>
      {tool === 'reorder' && <Reorder />}
      {tool === 'digest' && <Digest />}
      {tool === 'expiring' && <Expiring />}
      {tool === 'dead' && <Dead />}
      {tool === 'anomalies' && <Anomalies />}
    </div>
  );
}

function Reorder() {
  const { can } = useApp();
  const nav = useNavigate();
  const whs = useWarehouses();
  const [warehouse, setWarehouse] = useState('');
  const [days, setDays] = useState('30');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const r = useQuery({
    queryKey: ['reorder', warehouse, days],
    queryFn: () => http.get<{ items: Row[] }>('/smart/reorder', { warehouse_id: warehouse, days }),
  });
  const groups = useMemo(() => {
    type G = {
      key: string;
      warehouse_id: string;
      warehouse_name: string;
      supplier_id: string | null;
      supplier_name: string;
      items: Row[];
    };
    const m = new Map<string, G>();
    for (const i of r.data?.items ?? []) {
      const k = `${i.warehouse_id}:${i.supplier_id ?? ''}`;
      const g: G = m.get(k) ?? {
        key: k,
        warehouse_id: i.warehouse_id,
        warehouse_name: i.warehouse_name,
        supplier_id: i.supplier_id,
        supplier_name: i.supplier_name ?? 'Yetkazib beruvchi belgilanmagan',
        items: [],
      };
      g.items.push(i);
      m.set(k, g);
    }
    return [...m.values()];
  }, [r.data]);
  const draft = useMutation({
    mutationFn: (g: (typeof groups)[number]) =>
      http.post<Row>('/smart/reorder/draft', {
        warehouse_id: g.warehouse_id,
        supplier_id: g.supplier_id,
        items: g.items
          .map((i) => ({
            product_id: i.product_id,
            quantity: parseNum(edits[`${g.key}:${i.product_id}`] ?? i.suggest_qty),
          }))
          .filter((i) => i.quantity > 0),
      }),
    onSuccess: (d) => {
      toast.success(`Kirim qoralamasi ${d.number} yaratildi — narxlarni tekshirib o‘tkazing`);
      nav(`/documents/${d.id}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Card>
      <CardContent className="space-y-3 p-3">
        <div className="flex flex-wrap gap-2">
          <Select value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
            <option value="">Barcha omborlar</option>
            {whs.list.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
          <Select value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="14">14 kunlik sotuv</option>
            <option value="30">30 kunlik sotuv</option>
            <option value="60">60 kunlik sotuv</option>
            <option value="90">90 kunlik sotuv</option>
          </Select>
        </div>
        {r.isLoading ? (
          <Loading />
        ) : groups.length === 0 ? (
          <Empty>
            Hozircha buyurtma kerak emas ✓ (min qoldiq belgilang yoki sotuv tarixi to‘plansin)
          </Empty>
        ) : (
          groups.map((g) => (
            <div key={g.key} className="rounded-lg border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b p-2 text-sm">
                <span>
                  <b>{g.supplier_name}</b> → {g.warehouse_name} · {g.items.length} ta
                </span>
                {can('docs.receipt') && (
                  <Button size="sm" disabled={draft.isPending} onClick={() => draft.mutate(g)}>
                    Kirim qoralamasi yaratish
                  </Button>
                )}
              </div>
              <Table>
                <thead>
                  <tr>
                    <Th>Mahsulot</Th>
                    <Th right>Mavjud</Th>
                    <Th right>Kunlik sotuv</Th>
                    <Th right>Yetadi</Th>
                    <Th right>Buyurtma</Th>
                    {g.items[0]?.est_cost !== undefined && <Th right>Taxm. summa</Th>}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {g.items.map((i) => (
                    <tr key={i.product_id}>
                      <Td>
                        {i.name}
                        <div className="text-muted-foreground text-xs">{i.sku}</div>
                      </Td>
                      <Td right>
                        {qty(i.available)} {unit(i.base_unit)}
                      </Td>
                      <Td right>{qty(i.avg_daily)}</Td>
                      <Td
                        right
                        className={cn(
                          i.days_left != null && i.days_left < 3 && 'font-semibold text-rose-600',
                        )}
                      >
                        {i.days_left == null ? '—' : `${fmt(i.days_left)} kun`}
                      </Td>
                      <Td right className="w-28">
                        <NumInput
                          className="h-8"
                          value={edits[`${g.key}:${i.product_id}`] ?? String(i.suggest_qty)}
                          onChange={(e) =>
                            setEdits((s) => ({
                              ...s,
                              [`${g.key}:${i.product_id}`]: e.target.value,
                            }))
                          }
                        />
                      </Td>
                      {i.est_cost !== undefined && <Td right>{fmt(i.est_cost)}</Td>}
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

function Digest() {
  const { can } = useApp();
  const r = useQuery({ queryKey: ['digest'], queryFn: () => http.get<Row>('/smart/digest') });
  const send = useMutation({
    mutationFn: () => http.post('/settings/telegram-test'),
    onSuccess: () => toast.success('Telegramga yuborildi'),
    onError: (e: Error) => toast.error(e.message),
  });
  if (r.isLoading) return <Loading />;
  const html = String(r.data?.text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/<(?!\/?b>)/g, '&lt;')
    .replace(/\n/g, '<br>');
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />
        {can('settings.manage') && (
          <div className="flex items-center gap-2">
            <Button variant="outline" disabled={send.isPending} onClick={() => send.mutate()}>
              Telegramga yuborish
            </Button>
            <Link to="/settings" className="text-muted-foreground text-xs underline">
              Bot sozlash va har kuni avtomatik yuborish
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Expiring() {
  const { can, ctx } = useApp();
  const nav = useNavigate();
  const [days, setDays] = useState(String(ctx.settings.expiry_warn_days ?? 30));
  const r = useQuery({
    queryKey: ['expiring', days],
    queryFn: () => http.get<{ items: Row[] }>('/smart/expiring', { days }),
  });
  const items = r.data?.items ?? [];
  const writeOff = useMutation({
    mutationFn: (warehouseId: string) =>
      http.post<Row>('/documents', {
        doc_type: 'issue',
        warehouse_id: warehouseId,
        reason:
          (ctx.settings.issue_reasons ?? []).find((x) => /muddat/i.test(x)) ?? 'Muddati o‘tgan',
        note: 'Robot: muddati o‘tgan partiyalar',
        lines: items
          .filter((i) => i.warehouse_id === warehouseId && Number(i.days_left) < 0)
          .map((i) => ({ product_id: i.product_id, quantity: Number(i.qty), lot_id: i.lot_id })),
      }),
    onSuccess: (d) => {
      toast.success(`Hisobdan chiqarish qoralamasi ${d.number}`);
      nav(`/documents/${d.id}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const expiredWh = [
    ...new Set(items.filter((i) => Number(i.days_left) < 0).map((i) => i.warehouse_id)),
  ];
  return (
    <Card>
      <CardContent className="space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="7">7 kun ichida</option>
            <option value="30">30 kun</option>
            <option value="60">60 kun</option>
            <option value="90">90 kun</option>
          </Select>
          {can('docs.issue') &&
            expiredWh.map((w) => (
              <Button
                key={w}
                size="sm"
                variant="destructive"
                disabled={writeOff.isPending}
                onClick={() => writeOff.mutate(w)}
              >
                Muddati o‘tganlarni hisobdan chiqarish (
                {items.find((i) => i.warehouse_id === w)?.warehouse_name})
              </Button>
            ))}
        </div>
        {r.isLoading ? (
          <Loading />
        ) : !items.length ? (
          <Empty>Muddati yaqin partiya yo‘q ✓</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Mahsulot</Th>
                <Th>Ombor</Th>
                <Th>Partiya</Th>
                <Th>Muddat</Th>
                <Th right>Qoldiq</Th>
                {items[0]?.stock_value !== undefined && <Th right>Summa</Th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={`${i.warehouse_id}${i.lot_id}`}>
                  <Td>{i.product_name}</Td>
                  <Td>{i.warehouse_name}</Td>
                  <Td>{i.lot_no || '—'}</Td>
                  <Td
                    className={
                      Number(i.days_left) < 0
                        ? 'font-semibold text-rose-600'
                        : Number(i.days_left) <= 7
                          ? 'text-amber-600'
                          : ''
                    }
                  >
                    {dateOnly(i.expiry_date)} (
                    {Number(i.days_left) < 0 ? `${-i.days_left} kun o‘tgan` : `${i.days_left} kun`})
                  </Td>
                  <Td right>{qty(i.qty)}</Td>
                  {i.stock_value !== undefined && <Td right>{fmt(i.stock_value)}</Td>}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

function Dead() {
  const { ctx } = useApp();
  const [days, setDays] = useState(String(ctx.settings.dead_stock_days ?? 90));
  const r = useQuery({
    queryKey: ['dead', days],
    queryFn: () => http.get<{ items: Row[] }>('/smart/dead', { days }),
  });
  const items = r.data?.items ?? [];
  const total = items.reduce((s, i) => s + Number(i.stock_value ?? 0), 0);
  return (
    <Card>
      <CardContent className="space-y-2 p-3">
        <div className="flex items-center gap-2">
          <Select value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="30">30 kundan beri</option>
            <option value="60">60 kun</option>
            <option value="90">90 kun</option>
            <option value="180">180 kun</option>
          </Select>
          {items[0]?.stock_value !== undefined && (
            <span className="text-sm">
              Muzlagan pul: <b>{fmt(total)}</b> so‘m
            </span>
          )}
        </div>
        {r.isLoading ? (
          <Loading />
        ) : !items.length ? (
          <Empty>Harakatsiz tovar yo‘q ✓</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Mahsulot</Th>
                <Th>Ombor</Th>
                <Th right>Qoldiq</Th>
                <Th right>Harakatsiz</Th>
                {items[0]?.stock_value !== undefined && <Th right>Summa</Th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={`${i.warehouse_id}${i.product_id}`}>
                  <Td>
                    {i.product_name}
                    <div className="text-muted-foreground text-xs">{i.sku}</div>
                  </Td>
                  <Td>{i.warehouse_name}</Td>
                  <Td right>{qty(i.qty)}</Td>
                  <Td right>{i.idle_days} kun</Td>
                  {i.stock_value !== undefined && <Td right>{fmt(i.stock_value)}</Td>}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="text-muted-foreground text-xs">
          Maslahat: chegirma bilan soting, boshqa omborga ko‘chiring yoki yetkazib beruvchiga
          qaytaring.
        </p>
      </CardContent>
    </Card>
  );
}

function Anomalies() {
  const [days, setDays] = useState('30');
  const r = useQuery({
    queryKey: ['anomalies', days],
    queryFn: () => http.get<Row>('/smart/anomalies', { days }),
  });
  const d = r.data;
  const Section = ({
    title,
    rows,
    render,
    icon,
  }: {
    title: string;
    rows: Row[];
    render: (x: Row) => React.ReactNode;
    icon?: React.ReactNode;
  }) => (
    <div className="rounded-lg border">
      <div className="flex items-center gap-2 border-b p-2 text-sm font-medium">
        {icon}
        {title} <span className="text-muted-foreground">({rows.length})</span>
      </div>
      {rows.length === 0 ? (
        <div className="text-muted-foreground p-2 text-xs">Yo‘q ✓</div>
      ) : (
        <ul className="divide-y text-sm">
          {rows.slice(0, 30).map((x, i) => (
            <li key={i} className="p-2">
              {render(x)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <div className="space-y-2">
      <Select value={days} onChange={(e) => setDays(e.target.value)}>
        <option value="7">7 kun</option>
        <option value="30">30 kun</option>
        <option value="90">90 kun</option>
      </Select>
      {r.isLoading || !d ? (
        <Loading />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <Section
            title="Tannarxdan past sotuv"
            icon={<PackageX className="h-4 w-4 text-rose-600" />}
            rows={d.below_cost}
            render={(x) => (
              <span>
                <Link className="underline" to={`/documents/${x.document_id}`}>
                  {x.number}
                </Link>{' '}
                {x.product_name}: {qty(x.quantity)} × {fmt(x.unit_price)} (tannarx{' '}
                {fmt(x.unit_cost)}) — zarar <b className="text-rose-600">{fmt(x.loss)}</b> ·{' '}
                {x.user_name ?? ''}
              </span>
            )}
          />
          <Section
            title="Kirim narxi keskin o‘zgargan"
            rows={d.price_spikes}
            render={(x) => (
              <span>
                <Link className="underline" to={`/documents/${x.document_id}`}>
                  {x.number}
                </Link>{' '}
                {x.product_name}: {fmt(x.prev_cost)} → {fmt(x.unit_cost)} (<b>{x.change_pct}%</b>)
              </span>
            )}
          />
          <Section
            title="Katta kamomad / hisobdan chiqarish"
            rows={d.shrinkage}
            render={(x) => (
              <span>
                <Link className="underline" to={`/documents/${x.document_id}`}>
                  {x.number}
                </Link>{' '}
                {x.product_name}: −{qty(x.quantity)}{' '}
                {x.value !== undefined ? `(${fmt(x.value)})` : ''} · {x.user_name ?? ''}
              </span>
            )}
          />
          <Section
            title="Ko‘p storno qilganlar"
            rows={d.cancellations}
            render={(x) => (
              <span>
                {x.user_name ?? '—'}: {x.n} ta, {fmt(x.total)} so‘m
              </span>
            )}
          />
          <Section
            title="Ish vaqtidan tashqari (22:00–07:00) hujjatlar"
            rows={d.after_hours}
            render={(x) => (
              <span>
                <Link className="underline" to={`/documents/${x.document_id}`}>
                  {x.number}
                </Link>{' '}
                {dt(x.created_at)} · {x.user_name ?? ''} · {fmt(x.total_base)}
              </span>
            )}
          />
        </div>
      )}
    </div>
  );
}
