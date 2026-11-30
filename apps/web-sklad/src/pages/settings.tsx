import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Download,
  Monitor,
  Plus,
  Printer,
  RefreshCw,
  ScanBarcode,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Badge, Button, Card, CardContent, cn } from '@clary/ui-web';

import {
  Empty,
  Field,
  Loading,
  Modal,
  NumInput,
  PageHeader,
  Seg,
  Select,
  Table,
  Td,
  TextInput,
  Th,
} from '../components/ui';
import { http, type DeviceSettings, type Row } from '../lib/api';
import { mergeDeviceSettings, useAccounts, useApp, useWarehouses } from '../lib/ctx';
import { isTauri } from '../lib/device';
import { dateOnly, dt, fmt, parseNum, today } from '../lib/format';
import { listDesktopPrinters } from '../lib/print/printer';
import { usePrint } from '../lib/print/use-print';
import { useScanner } from '../lib/scanner/use-scanner';

type Tab = 'device' | 'company' | 'users' | 'roles' | 'devices' | 'period' | 'telegram' | 'desktop';

export default function SettingsPage() {
  const { can } = useApp();
  const [tab, setTab] = useState<Tab>('device');
  return (
    <div className="space-y-3">
      <PageHeader title="Sozlamalar" />
      <Seg
        value={tab}
        onChange={setTab}
        options={[
          { value: 'device', label: 'Bu qurilma va printerlar' },
          { value: 'company', label: 'Kompaniya', hidden: !can('settings.manage') },
          { value: 'users', label: 'Xodimlar', hidden: !can('users.manage') },
          { value: 'roles', label: 'Rollar (RBAC)', hidden: !can('users.manage') },
          { value: 'devices', label: 'Qurilmalar', hidden: !can('devices.manage') },
          { value: 'period', label: 'Davr yopish', hidden: !can('period.close') },
          { value: 'telegram', label: 'Telegram', hidden: !can('settings.manage') },
          { value: 'desktop', label: 'Ilovalar' },
        ]}
      />
      {tab === 'device' && <ThisDevice />}
      {tab === 'company' && <Company />}
      {tab === 'users' && <Users />}
      {tab === 'roles' && <Roles />}
      {tab === 'devices' && <Devices />}
      {tab === 'period' && <Period />}
      {tab === 'telegram' && <Telegram />}
      {tab === 'desktop' && <Desktop />}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Bu qurilma: chek / yorliq / A4 printer, skaner
// -----------------------------------------------------------------------------
const LABEL_SIZES = [
  { w: 58, h: 40 },
  { w: 58, h: 30 },
  { w: 43, h: 25 },
  { w: 40, h: 30 },
  { w: 30, h: 20 },
  { w: 100, h: 50 },
];

function ThisDevice() {
  const { ctx, device, refresh } = useApp();
  const accounts = useAccounts();
  const whs = useWarehouses();
  const print = usePrint();
  const qc = useQueryClient();
  const [s, setS] = useState<DeviceSettings>(device);
  const [printers, setPrinters] = useState<string[]>([]);
  const [scans, setScans] = useState<Array<{ raw: string; ms: number }>>([]);
  useEffect(() => setS(device), [device]);
  useEffect(() => {
    if (isTauri()) void listDesktopPrinters().then(setPrinters);
  }, []);
  useScanner((e) => setScans((x) => [{ raw: e.raw, ms: e.avgGapMs }, ...x].slice(0, 5)), {
    priority: 20,
  });

  const save = useMutation({
    mutationFn: () => http.patch(`/devices/${ctx.device!.id}`, { settings: s }),
    onSuccess: () => {
      toast.success('Qurilma sozlamasi saqlandi');
      refresh();
      void qc.invalidateQueries({ queryKey: ['ctx'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!ctx.device) {
    return (
      <Card>
        <CardContent className="flex items-center justify-between p-4 text-sm">
          Qurilma ro‘yxatga olinmoqda…
          <Button variant="outline" size="sm" onClick={refresh}>
            <RefreshCw className="h-4 w-4" /> Yangilash
          </Button>
        </CardContent>
      </Card>
    );
  }
  const r = s.receipt;
  const l = s.label;
  const setR = (p: Partial<DeviceSettings['receipt']>) =>
    setS((x) => ({ ...x, receipt: { ...x.receipt, ...p } }));
  const setL = (p: Partial<DeviceSettings['label']>) =>
    setS((x) => ({ ...x, label: { ...x.label, ...p } }));
  const desktop = isTauri();
  const targets = (
    <>
      <option value="browser">Brauzer (chop etish oynasi)</option>
      <option value="desktop" disabled={!desktop}>
        Desktop ilova — so‘rovsiz{desktop ? '' : ' (faqat CLARY Sklad desktop’da)'}
      </option>
      <option value="none">Chop etmaslik</option>
    </>
  );
  const printerSelect = (value: string, on: (v: string) => void) =>
    desktop ? (
      <Select value={value} onChange={(e) => on(e.target.value)}>
        <option value="">Windows standart printeri</option>
        {printers.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </Select>
    ) : (
      <TextInput value={value} disabled placeholder="Desktop ilovada tanlanadi" />
    );
  const sample: Row = {
    number: 'S-SINOV-000001',
    doc_type: 'sale',
    created_at: new Date().toISOString(),
    cashier_name: ctx.user.full_name ?? '',
    total: 37500,
    discount_total: 2500,
    meta: { change: 2500 },
    customer_code: 'WALKIN',
    lines: [
      {
        product_name: 'Sinov mahsulot — Shakar 1 kg',
        quantity: 2,
        price: 12000,
        discount: 0,
        amount: 24000,
        base_unit: 'pcs',
        unit_factor: 1,
      },
      {
        product_name: 'Кириллица / Lotin ʻoʻ test',
        quantity: 1,
        price: 16000,
        discount: 2500,
        amount: 13500,
        base_unit: 'pcs',
        unit_factor: 1,
      },
    ],
    payments: [{ account_name: 'Naqd', amount: 37500 }],
  };

  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold">{ctx.device.name}</div>
              <div className="text-muted-foreground text-xs">
                {desktop ? 'CLARY Sklad desktop' : 'Brauzer'} ·{' '}
                <Badge
                  variant={
                    ctx.device.status === 'active'
                      ? 'success'
                      : ctx.device.status === 'blocked'
                        ? 'destructive'
                        : 'warning'
                  }
                >
                  {ctx.device.status === 'active'
                    ? 'tasdiqlangan'
                    : ctx.device.status === 'blocked'
                      ? 'bloklangan'
                      : 'tasdiq kutmoqda'}
                </Badge>
              </div>
            </div>
            <Button disabled={save.isPending} onClick={() => save.mutate()}>
              Saqlash
            </Button>
          </div>
          <div className="flex items-center gap-2 text-sm font-medium">
            <Printer className="h-4 w-4" /> Chek printeri
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Qayerga">
              <Select
                value={r.target}
                onChange={(e) =>
                  setR({ target: e.target.value as DeviceSettings['receipt']['target'] })
                }
              >
                {targets}
              </Select>
            </Field>
            <Field label="Printer">
              {printerSelect(r.printer_name, (v) => setR({ printer_name: v }))}
            </Field>
            <Field label="Chek kengligi">
              <Seg
                value={String(r.width_mm)}
                onChange={(v) => setR({ width_mm: Number(v) as 58 | 80, dots: undefined })}
                options={[
                  { value: '80', label: '80 mm' },
                  { value: '58', label: '58 mm' },
                ]}
              />
            </Field>
            <Field
              label="Nuqta kengligi (kalibrlash)"
              hint="80mm → 576 (ba’zi printer 512), 58mm → 384"
            >
              <Select
                value={String(r.dots ?? '')}
                onChange={(e) =>
                  setR({ dots: e.target.value ? Number(e.target.value) : undefined })
                }
              >
                <option value="">Avtomatik</option>
                {[384, 432, 512, 576, 640].map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Shrift o‘lchami">
              <Select
                value={String(r.font_scale)}
                onChange={(e) => setR({ font_scale: Number(e.target.value) })}
              >
                {[0.85, 1, 1.15, 1.3].map((f) => (
                  <option key={f} value={f}>
                    {f === 1 ? 'Standart' : `${Math.round(f * 100)}%`}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nusxa">
              <Select
                value={String(r.copies)}
                onChange={(e) => setR({ copies: Number(e.target.value) })}
              >
                {[1, 2, 3].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={r.auto_print}
                onChange={(e) => setR({ auto_print: e.target.checked })}
              />{' '}
              Sotuvdan keyin avtomatik chop etish
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={r.cut}
                onChange={(e) => setR({ cut: e.target.checked })}
              />{' '}
              Avto-kesish
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={r.open_drawer}
                onChange={(e) => setR({ open_drawer: e.target.checked })}
              />{' '}
              Pul qutisini ochish
            </label>
          </div>
          <Button variant="outline" size="sm" onClick={() => void print.receipt(sample)}>
            Sinov cheki (saqlangan sozlama bilan)
          </Button>
          <ReceiptPreview html={print.receiptPreviewHtml(sample)} widthMm={r.width_mm} />
        </CardContent>
      </Card>

      <div className="space-y-3">
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Printer className="h-4 w-4" /> Yorliq (label / shtrix-kod) printeri
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Qayerga">
                <Select
                  value={l.target}
                  onChange={(e) =>
                    setL({ target: e.target.value as DeviceSettings['label']['target'] })
                  }
                >
                  {targets}
                </Select>
              </Field>
              <Field label="Printer">
                {printerSelect(l.printer_name, (v) => setL({ printer_name: v }))}
              </Field>
              <Field
                label="Til (protokol)"
                hint="Xprinter/TSC label — TSPL; chek printeri — ESC/POS"
              >
                <Select
                  value={l.protocol}
                  onChange={(e) => setL({ protocol: e.target.value as 'tspl' | 'escpos' })}
                >
                  <option value="tspl">TSPL</option>
                  <option value="escpos">ESC/POS</option>
                </Select>
              </Field>
              <Field label="O‘lcham (mm)">
                <Select
                  value={`${l.width_mm}x${l.height_mm}`}
                  onChange={(e) => {
                    const [w, h] = e.target.value.split('x').map(Number);
                    setL({ width_mm: w!, height_mm: h! });
                  }}
                >
                  {LABEL_SIZES.map((z) => (
                    <option key={`${z.w}x${z.h}`} value={`${z.w}x${z.h}`}>
                      {z.w} × {z.h}
                    </option>
                  ))}
                  {!LABEL_SIZES.some((z) => z.w === l.width_mm && z.h === l.height_mm) && (
                    <option value={`${l.width_mm}x${l.height_mm}`}>
                      {l.width_mm} × {l.height_mm}
                    </option>
                  )}
                </Select>
              </Field>
              <Field label="Kenglik / balandlik (qo‘lda)">
                <div className="flex gap-1">
                  <NumInput
                    value={String(l.width_mm)}
                    onChange={(e) => setL({ width_mm: parseNum(e.target.value) || l.width_mm })}
                  />
                  <NumInput
                    value={String(l.height_mm)}
                    onChange={(e) => setL({ height_mm: parseNum(e.target.value) || l.height_mm })}
                  />
                </div>
              </Field>
              <Field label="Oraliq (gap) mm / DPI">
                <div className="flex gap-1">
                  <NumInput
                    value={String(l.gap_mm)}
                    onChange={(e) => setL({ gap_mm: parseNum(e.target.value) })}
                  />
                  <Select
                    value={String(l.dpi)}
                    onChange={(e) => setL({ dpi: Number(e.target.value) as 203 | 300 })}
                  >
                    <option value="203">203</option>
                    <option value="300">300</option>
                  </Select>
                </div>
              </Field>
              <Field label="Kod turi">
                <Select
                  value={l.barcode}
                  onChange={(e) =>
                    setL({ barcode: e.target.value as DeviceSettings['label']['barcode'] })
                  }
                >
                  <option value="code128">Code128 (har qanday kod)</option>
                  <option value="ean13">EAN-13</option>
                  <option value="qr">QR</option>
                </Select>
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={l.show_price}
                  onChange={(e) => setL({ show_price: e.target.checked })}
                />{' '}
                Narxni chiqarish
              </label>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void print.labels([
                  {
                    name: 'Sinov yorlig‘i — Shakar 1 kg',
                    sku: 'P000001',
                    barcode: '4780000000017',
                    price: 12000,
                    copies: 1,
                  },
                ])
              }
            >
              Sinov yorlig‘i
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="text-sm font-medium">A4 (nakladnoy, akt sverka, hisobot)</div>
            <Field label="Qayerga">
              <Select
                value={s.a4.target}
                onChange={(e) =>
                  setS((x) => ({
                    ...x,
                    a4: { ...x.a4, target: e.target.value as DeviceSettings['a4']['target'] },
                  }))
                }
              >
                <option value="browser">Brauzer (desktop’da — standart printerga so‘rovsiz)</option>
                <option value="none">Chop etmaslik</option>
              </Select>
            </Field>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ScanBarcode className="h-4 w-4" /> Skaner (shtrix-kod / QR)
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={s.scanner.enabled}
                  onChange={(e) =>
                    setS((x) => ({ ...x, scanner: { ...x.scanner, enabled: e.target.checked } }))
                  }
                />{' '}
                USB/Bluetooth skaner yoqilgan
              </label>
              <Field
                label="Belgi oralig‘i (ms)"
                hint="Skaner 35 ms dan tez yozadi; sekin skaner — 60"
              >
                <NumInput
                  value={String(s.scanner.max_gap_ms)}
                  onChange={(e) =>
                    setS((x) => ({
                      ...x,
                      scanner: {
                        ...x.scanner,
                        max_gap_ms: Math.round(parseNum(e.target.value)) || 35,
                      },
                    }))
                  }
                />
              </Field>
              <Field label="Standart kassa hisobi">
                <Select
                  value={s.default_cash_account_id ?? ''}
                  onChange={(e) =>
                    setS((x) => ({ ...x, default_cash_account_id: e.target.value || null }))
                  }
                >
                  <option value="">Naqd kassa</option>
                  {accounts.list.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Qurilma ombori" hint="Administrator Qurilmalar bo‘limida belgilaydi">
                <TextInput
                  disabled
                  value={whs.list.find((w) => w.id === ctx.device?.warehouse_id)?.name ?? '—'}
                />
              </Field>
            </div>
            <div className="rounded-md border p-2 text-sm">
              <div className="text-muted-foreground mb-1 text-xs">
                Sinov: istalgan kodni skanerlang (kursor qayerda bo‘lishi muhim emas, raskladka ham)
              </div>
              {scans.length === 0 ? (
                <span className="text-muted-foreground">Kutilmoqda…</span>
              ) : (
                scans.map((x, i) => (
                  <div key={i} className="font-mono">
                    {x.raw} <span className="text-muted-foreground text-xs">({x.ms} ms)</span>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ReceiptPreview({ html, widthMm }: { html: string; widthMm: 58 | 80 }) {
  return (
    <div className="bg-muted/40 flex justify-center rounded-md p-3">
      <iframe
        title="Chek ko‘rinishi"
        srcDoc={html}
        className="h-[420px] rounded bg-white shadow"
        style={{ width: widthMm === 58 ? 210 : 300 }}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Kompaniya
// -----------------------------------------------------------------------------
function Company() {
  const { refresh } = useApp();
  const whs = useWarehouses();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => http.get<Row>('/settings') });
  const [f, setF] = useState<Row | null>(null);
  useEffect(() => {
    if (q.data)
      setF({
        ...q.data,
        issue_reasons: (q.data.issue_reasons ?? []).join('\n'),
        expense_categories: (q.data.expense_categories ?? []).join('\n'),
      });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => {
      const v = f!;
      const lines = (s: string) =>
        String(s ?? '')
          .split('\n')
          .map((x) => x.trim())
          .filter(Boolean);
      return http.patch('/settings', {
        company_name: v.company_name,
        legal_name: v.legal_name,
        inn: v.inn,
        address: v.address,
        phone: v.phone,
        usd_rate: parseNum(v.usd_rate),
        vat_rate: parseNum(v.vat_rate),
        vat_included: !!v.vat_included,
        require_shift: !!v.require_shift,
        require_registered_device: !!v.require_registered_device,
        allow_expired_sale: !!v.allow_expired_sale,
        expiry_warn_days: Math.round(parseNum(v.expiry_warn_days)),
        dead_stock_days: Math.round(parseNum(v.dead_stock_days)),
        price_spike_pct: parseNum(v.price_spike_pct),
        safety_days: Math.round(parseNum(v.safety_days)),
        default_lead_days: Math.round(parseNum(v.default_lead_days)),
        default_warehouse_id: v.default_warehouse_id || null,
        receipt_header: v.receipt_header ?? '',
        receipt_footer: v.receipt_footer ?? '',
        receipt_show_qr: !!v.receipt_show_qr,
        issue_reasons: lines(v.issue_reasons),
        expense_categories: lines(v.expense_categories),
      });
    },
    onSuccess: () => {
      toast.success('Sozlamalar saqlandi');
      refresh();
      void qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!f) return <Loading />;
  const set =
    (k: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setF((s) => ({
        ...s!,
        [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value,
      }));
  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Kompaniya nomi (chekda)">
            <TextInput value={f.company_name ?? ''} onChange={set('company_name')} />
          </Field>
          <Field label="Yuridik nomi">
            <TextInput value={f.legal_name ?? ''} onChange={set('legal_name')} />
          </Field>
          <Field label="STIR (INN)">
            <TextInput value={f.inn ?? ''} onChange={set('inn')} />
          </Field>
          <Field label="Manzil">
            <TextInput value={f.address ?? ''} onChange={set('address')} />
          </Field>
          <Field label="Telefon">
            <TextInput value={f.phone ?? ''} onChange={set('phone')} />
          </Field>
          <Field label="Standart ombor">
            <Select value={f.default_warehouse_id ?? ''} onChange={set('default_warehouse_id')}>
              <option value="">—</option>
              {whs.list.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Dollar kursi (1 USD)">
            <NumInput value={String(f.usd_rate ?? '')} onChange={set('usd_rate')} />
          </Field>
          <Field label="QQS %">
            <NumInput value={String(f.vat_rate ?? '')} onChange={set('vat_rate')} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!f.vat_included} onChange={set('vat_included')} />{' '}
            Narxlar QQS bilan (chekda “shu jumladan QQS”)
          </label>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!f.require_shift} onChange={set('require_shift')} />{' '}
            Kassada sotish uchun smena majburiy
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.require_registered_device}
              onChange={set('require_registered_device')}
            />{' '}
            Faqat tasdiqlangan qurilmalardan ishlash
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.allow_expired_sale}
              onChange={set('allow_expired_sale')}
            />{' '}
            Muddati o‘tgan partiyani sotishga ruxsat
          </label>
        </div>
        <div className="grid gap-3 md:grid-cols-5">
          <Field label="Muddat ogohlantirishi (kun)">
            <NumInput value={String(f.expiry_warn_days ?? '')} onChange={set('expiry_warn_days')} />
          </Field>
          <Field label="O‘lik tovar (kun)">
            <NumInput value={String(f.dead_stock_days ?? '')} onChange={set('dead_stock_days')} />
          </Field>
          <Field label="Narx sakrashi %">
            <NumInput value={String(f.price_spike_pct ?? '')} onChange={set('price_spike_pct')} />
          </Field>
          <Field label="Zaxira kunlari">
            <NumInput value={String(f.safety_days ?? '')} onChange={set('safety_days')} />
          </Field>
          <Field label="Yetkazish (kun, standart)">
            <NumInput
              value={String(f.default_lead_days ?? '')}
              onChange={set('default_lead_days')}
            />
          </Field>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Chek boshi (qo‘shimcha matn)">
            <TextInput value={f.receipt_header ?? ''} onChange={set('receipt_header')} />
          </Field>
          <Field label="Chek oxiri">
            <TextInput value={f.receipt_footer ?? ''} onChange={set('receipt_footer')} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!f.receipt_show_qr}
              onChange={set('receipt_show_qr')}
            />{' '}
            Chekda QR (vozvrat uchun skanerlanadi)
          </label>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Hisobdan chiqarish sabablari (har qatorda bittadan)">
            <textarea
              rows={5}
              className="bg-background rounded-md border p-2 text-sm"
              value={f.issue_reasons}
              onChange={set('issue_reasons')}
            />
          </Field>
          <Field label="Xarajat turlari">
            <textarea
              rows={5}
              className="bg-background rounded-md border p-2 text-sm"
              value={f.expense_categories}
              onChange={set('expense_categories')}
            />
          </Field>
        </div>
        <Button disabled={save.isPending} onClick={() => save.mutate()}>
          Saqlash
        </Button>
      </CardContent>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Xodimlar va rollar (RBAC)
// -----------------------------------------------------------------------------
function Users() {
  const { ctx } = useApp();
  const users = useQuery({ queryKey: ['users'], queryFn: () => http.get<Row[]>('/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => http.get<Row[]>('/roles') });
  const whs = useWarehouses();
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex items-center justify-between border-b p-3">
          <span className="text-sm">
            Xodimlar o‘z CLARY akkaunti (email) bilan kiradi. Akkaunti yo‘q bo‘lsa — parol bilan
            yaratiladi.
          </span>
          <Button onClick={() => setEdit('new')}>
            <Plus className="h-4 w-4" /> Xodim qo‘shish
          </Button>
        </div>
        {users.isLoading ? (
          <Loading />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Xodim</Th>
                <Th>Rol</Th>
                <Th>Omborlar</Th>
                <Th>Holat</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {(users.data ?? []).map((u) => (
                <tr key={u.user_id} className={cn(!u.is_active && 'opacity-50')}>
                  <Td>
                    <div className="font-medium">
                      {u.full_name ?? u.email}
                      {u.user_id === ctx.user.id ? ' (siz)' : ''}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {u.email}
                      {u.phone ? ` · ${u.phone}` : ''}
                    </div>
                  </Td>
                  <Td>
                    <Badge variant={u.is_owner ? 'default' : 'secondary'}>{u.role_name}</Badge>
                  </Td>
                  <Td className="text-xs">
                    {u.warehouse_ids?.length
                      ? u.warehouse_ids
                          .map((id: string) => whs.list.find((w) => w.id === id)?.name ?? '?')
                          .join(', ')
                      : 'Hammasi'}
                  </Td>
                  <Td>
                    {u.is_active ? (
                      <Badge variant="success">faol</Badge>
                    ) : (
                      <Badge variant="destructive">o‘chirilgan</Badge>
                    )}
                  </Td>
                  <Td right>
                    {!u.is_owner && u.user_id !== ctx.user.id && (
                      <Button size="sm" variant="ghost" onClick={() => setEdit(u)}>
                        O‘zgartirish
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </CardContent>
      {edit && (
        <UserDialog
          user={edit === 'new' ? null : edit}
          roles={roles.data ?? []}
          onClose={() => setEdit(null)}
        />
      )}
    </Card>
  );
}

function UserDialog({
  user,
  roles,
  onClose,
}: {
  user: Row | null;
  roles: Row[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const whs = useWarehouses();
  const [f, setF] = useState({
    email: user?.email ?? '',
    full_name: user?.full_name ?? '',
    phone: user?.phone ?? '',
    password: '',
    role_id:
      user?.role_id ?? roles.find((r) => r.code === (user?.role_code ?? 'cashier'))?.id ?? '',
    all: !user?.warehouse_ids?.length,
    warehouse_ids: (user?.warehouse_ids ?? []) as string[],
    is_active: user?.is_active ?? true,
  });
  const assignable = roles.filter((r) => r.code !== 'owner');
  const m = useMutation({
    mutationFn: () =>
      user
        ? http.patch(`/users/${user.user_id}`, {
            role_id: f.role_id,
            warehouse_ids: f.all ? null : f.warehouse_ids,
            is_active: f.is_active,
            full_name: f.full_name || null,
            phone: f.phone || null,
          })
        : http.post<Row>('/users', {
            email: f.email,
            full_name: f.full_name || null,
            phone: f.phone || null,
            password: f.password || undefined,
            role_id: f.role_id,
            warehouse_ids: f.all ? null : f.warehouse_ids,
          }),
    onSuccess: (r) => {
      toast.success(
        user
          ? 'Saqlandi'
          : (r as Row).account_created
            ? 'Xodim qo‘shildi — akkaunt yaratildi (email + parol bilan kiradi)'
            : 'Xodim qo‘shildi',
      );
      void qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const role = roles.find((r) => r.id === f.role_id);
  return (
    <Modal
      open
      onClose={onClose}
      title={user ? (user.full_name ?? user.email) : 'Xodim qo‘shish'}
      footer={
        <Button
          disabled={(!user && !f.email) || !f.role_id || m.isPending}
          onClick={() => m.mutate()}
        >
          Saqlash
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {!user && (
          <Field label="Email *" className="sm:col-span-2">
            <TextInput
              type="email"
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
            />
          </Field>
        )}
        <Field label="F.I.Sh.">
          <TextInput
            value={f.full_name}
            onChange={(e) => setF({ ...f, full_name: e.target.value })}
          />
        </Field>
        <Field label="Telefon">
          <TextInput value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        {!user && (
          <Field
            label="Parol (akkaunt yo‘q bo‘lsa)"
            hint="Kamida 8 belgi. Akkaunt bor bo‘lsa — bo‘sh qoldiring"
            className="sm:col-span-2"
          >
            <TextInput
              type="text"
              autoComplete="new-password"
              value={f.password}
              onChange={(e) => setF({ ...f, password: e.target.value })}
            />
          </Field>
        )}
        <Field label="Rol *" className="sm:col-span-2">
          <Select value={f.role_id} onChange={(e) => setF({ ...f, role_id: e.target.value })}>
            {assignable.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.is_system ? '' : ' (maxsus)'}
              </option>
            ))}
          </Select>
        </Field>
        {role && (
          <p className="text-muted-foreground text-xs sm:col-span-2">
            {role.description ?? ''} · chegirma limiti {role.max_discount_pct}%
          </p>
        )}
        <div className="space-y-1 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.all}
              onChange={(e) => setF({ ...f, all: e.target.checked })}
            />{' '}
            Barcha omborlarda ishlaydi
          </label>
          {!f.all && (
            <div className="flex flex-wrap gap-3">
              {whs.list.map((w) => (
                <label key={w.id} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={f.warehouse_ids.includes(w.id)}
                    onChange={(e) =>
                      setF({
                        ...f,
                        warehouse_ids: e.target.checked
                          ? [...f.warehouse_ids, w.id]
                          : f.warehouse_ids.filter((x) => x !== w.id),
                      })
                    }
                  />
                  {w.name}
                </label>
              ))}
            </div>
          )}
        </div>
        {user && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.is_active}
              onChange={(e) => setF({ ...f, is_active: e.target.checked })}
            />{' '}
            Faol (o‘chirilsa kira olmaydi)
          </label>
        )}
      </div>
    </Modal>
  );
}

function Roles() {
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => http.get<Row[]>('/roles') });
  const cat = useQuery({
    queryKey: ['permissions'],
    queryFn: () =>
      http.get<{ permissions: Array<{ key: string; group: string; label: string }> }>(
        '/permissions',
      ),
  });
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: (id: string) => http.del(`/roles/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['roles'] }),
    onError: (e: Error) => toast.error(e.message),
  });
  const labels = new Map((cat.data?.permissions ?? []).map((p) => [p.key, p.label]));
  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex items-center justify-between border-b p-3">
          <span className="text-sm">
            Tizim rollari tayyor. O‘zingizga mos rol kerak bo‘lsa — maxsus rol yarating.
          </span>
          <Button onClick={() => setEdit('new')}>
            <Plus className="h-4 w-4" /> Maxsus rol
          </Button>
        </div>
        {roles.isLoading ? (
          <Loading />
        ) : (
          <div className="divide-y">
            {(roles.data ?? []).map((r) => (
              <div key={r.id} className="flex flex-wrap items-start justify-between gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {r.name}{' '}
                    {r.is_system ? (
                      <Badge variant="secondary">tizim</Badge>
                    ) : (
                      <Badge variant="info">maxsus</Badge>
                    )}{' '}
                    <span className="text-muted-foreground text-xs">
                      {r.users} xodim · chegirma {r.max_discount_pct}%
                    </span>
                  </div>
                  <div className="text-muted-foreground mt-1 text-xs">
                    {(r.permissions as string[]).map((p) => labels.get(p) ?? p).join(' · ')}
                  </div>
                </div>
                {!r.is_system && (
                  <span className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => setEdit(r)}>
                      Tahrir
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => window.confirm(`${r.name} o‘chirilsinmi?`) && del.mutate(r.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </span>
                )}
                {r.is_system && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setEdit({
                        ...r,
                        id: undefined,
                        code: `${r.code}_2`,
                        name: `${r.name} (nusxa)`,
                        is_system: false,
                      })
                    }
                  >
                    Nusxa olish
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
      {edit && (
        <RoleDialog
          role={edit === 'new' ? null : edit}
          catalog={cat.data?.permissions ?? []}
          onClose={() => setEdit(null)}
        />
      )}
    </Card>
  );
}

function RoleDialog({
  role,
  catalog,
  onClose,
}: {
  role: Row | null;
  catalog: Array<{ key: string; group: string; label: string }>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    code: role?.code ?? '',
    name: role?.name ?? '',
    description: role?.description ?? '',
    max_discount_pct: String(role?.max_discount_pct ?? 0),
    permissions: new Set<string>((role?.permissions as string[]) ?? []),
  });
  const groups = useMemo(() => {
    const m = new Map<string, typeof catalog>();
    for (const p of catalog) m.set(p.group, [...(m.get(p.group) ?? []), p]);
    return [...m.entries()];
  }, [catalog]);
  const m = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name,
        description: f.description || null,
        permissions: [...f.permissions],
        max_discount_pct: parseNum(f.max_discount_pct),
      };
      return role?.id
        ? http.patch(`/roles/${role.id}`, body)
        : http.post('/roles', { ...body, code: f.code });
    },
    onSuccess: () => {
      toast.success('Rol saqlandi');
      void qc.invalidateQueries({ queryKey: ['roles'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = (k: string) =>
    setF((s) => {
      const p = new Set(s.permissions);
      if (p.has(k)) p.delete(k);
      else p.add(k);
      return { ...s, permissions: p };
    });
  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={role?.id ? role.name : 'Maxsus rol'}
      footer={
        <Button
          disabled={!f.name || (!role?.id && !/^[a-z][a-z0-9_]{1,39}$/.test(f.code)) || m.isPending}
          onClick={() => m.mutate()}
        >
          Saqlash
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {!role?.id && (
          <Field label="Kod (lotin, kichik)">
            <TextInput
              value={f.code}
              onChange={(e) =>
                setF({ ...f, code: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })
              }
              placeholder="katta_kassir"
            />
          </Field>
        )}
        <Field label="Nomi">
          <TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Chegirma limiti %">
          <NumInput
            value={f.max_discount_pct}
            onChange={(e) => setF({ ...f, max_discount_pct: e.target.value })}
          />
        </Field>
        <Field label="Tavsif" className="sm:col-span-3">
          <TextInput
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {groups.map(([g, list]) => (
          <div key={g} className="rounded-md border p-2">
            <div className="mb-1 text-sm font-medium">{g}</div>
            {list.map((p) => (
              <label key={p.key} className="flex items-center gap-2 py-0.5 text-sm">
                <input
                  type="checkbox"
                  checked={f.permissions.has(p.key)}
                  onChange={() => toggle(p.key)}
                />{' '}
                {p.label}
              </label>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Qurilmalar
// -----------------------------------------------------------------------------
function Devices() {
  const { ctx } = useApp();
  const qc = useQueryClient();
  const whs = useWarehouses();
  const list = useQuery({ queryKey: ['devices'], queryFn: () => http.get<Row[]>('/devices') });
  const upd = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Row }) => http.patch(`/devices/${id}`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['devices'] });
      void qc.invalidateQueries({ queryKey: ['ctx'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: (id: string) => http.del<Row>(`/devices/${id}`),
    onSuccess: (r) => {
      toast.success(r?.blocked ? 'Qurilmada tarix bor — bloklandi' : 'O‘chirildi');
      void qc.invalidateQueries({ queryKey: ['devices'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Card>
      <CardContent className="p-0">
        {list.isLoading ? (
          <Loading />
        ) : !list.data?.length ? (
          <Empty>Qurilma yo‘q</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Qurilma</Th>
                <Th>Ombor</Th>
                <Th>Printer</Th>
                <Th>Oxirgi faollik</Th>
                <Th>Holat</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.data.map((d) => {
                const s = mergeDeviceSettings(d.settings);
                return (
                  <tr key={d.id}>
                    <Td>
                      <div className="flex items-center gap-1 font-medium">
                        <Monitor className="h-4 w-4" />
                        {d.name}
                        {d.id === ctx.device?.id ? ' (shu)' : ''}
                      </div>
                      <div className="text-muted-foreground text-xs">{d.platform}</div>
                    </Td>
                    <Td>
                      <Select
                        className="h-8"
                        value={d.warehouse_id ?? ''}
                        onChange={(e) =>
                          upd.mutate({ id: d.id, body: { warehouse_id: e.target.value || null } })
                        }
                      >
                        <option value="">—</option>
                        {whs.list.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </Select>
                    </Td>
                    <Td className="text-xs">
                      Chek:{' '}
                      {s.receipt.target === 'desktop'
                        ? s.receipt.printer_name || 'standart'
                        : s.receipt.target}{' '}
                      · {s.receipt.width_mm}mm
                      <div>
                        Yorliq: {s.label.width_mm}×{s.label.height_mm}{' '}
                        {s.label.protocol.toUpperCase()}
                      </div>
                    </Td>
                    <Td className="text-xs">
                      {dt(d.last_seen_at)}
                      <div className="text-muted-foreground">{d.last_user_name ?? ''}</div>
                    </Td>
                    <Td>
                      <Select
                        className="h-8"
                        value={d.status}
                        onChange={(e) => upd.mutate({ id: d.id, body: { status: e.target.value } })}
                      >
                        <option value="active">Tasdiqlangan</option>
                        <option value="pending">Kutmoqda</option>
                        <option value="blocked">Bloklangan</option>
                      </Select>
                    </Td>
                    <Td right className="whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const n = window.prompt('Qurilma nomi', d.name);
                          if (n && n.trim()) upd.mutate({ id: d.id, body: { name: n.trim() } });
                        }}
                      >
                        Nom
                      </Button>
                      {d.id !== ctx.device?.id && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => window.confirm('O‘chirilsinmi?') && del.mutate(d.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

// -----------------------------------------------------------------------------
// Davr yopish, Telegram, Desktop
// -----------------------------------------------------------------------------
function Period() {
  const { ctx, refresh } = useApp();
  const [d, setD] = useState(ctx.closed_through ?? '');
  const m = useMutation({
    mutationFn: (through: string | null) => http.post('/settings/close-period', { through }),
    onSuccess: () => {
      toast.success('Saqlandi');
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Card>
      <CardContent className="space-y-3 p-4 text-sm">
        <p>
          Yopilgan sanagacha (shu kun ham) hujjat yaratib, o‘tkazib bo‘lmaydi — o‘tgan oy
          hisobotlari o‘zgarmaydi. Storno bugungi sana bilan yoziladi, shuning uchun yopilgan davrga
          ta’sir qilmaydi.
        </p>
        <p>
          Hozir:{' '}
          <b>
            {ctx.closed_through ? `${dateOnly(ctx.closed_through)} gacha yopilgan` : 'davr ochiq'}
          </b>
        </p>
        <div className="flex items-end gap-2">
          <Field label="Qaysi sanagacha yopish">
            <input
              type="date"
              max={today()}
              value={d}
              onChange={(e) => setD(e.target.value)}
              className="bg-background h-9 rounded-md border px-2 text-sm"
            />
          </Field>
          <Button
            disabled={!d || m.isPending}
            onClick={() => window.confirm(`${dateOnly(d)} gacha davr yopilsinmi?`) && m.mutate(d)}
          >
            Yopish
          </Button>
          {ctx.closed_through && (
            <Button
              variant="outline"
              disabled={m.isPending}
              onClick={() => window.confirm('Davr qayta ochilsinmi?') && m.mutate(null)}
            >
              Qayta ochish
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function Telegram() {
  const q = useQuery({ queryKey: ['settings'], queryFn: () => http.get<Row>('/settings') });
  const qc = useQueryClient();
  const [f, setF] = useState<Row | null>(null);
  useEffect(() => {
    if (q.data)
      setF({
        telegram_bot_token: q.data.telegram_bot_token,
        telegram_chat_id: q.data.telegram_chat_id,
        telegram_daily: q.data.telegram_daily,
        telegram_hour: q.data.telegram_hour,
      });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      http.patch('/settings', { ...f, telegram_hour: Math.round(parseNum(f!.telegram_hour)) }),
    onSuccess: () => {
      toast.success('Saqlandi');
      void qc.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const test = useMutation({
    mutationFn: () => http.post('/settings/telegram-test'),
    onSuccess: () => toast.success('Yuborildi — Telegramni tekshiring'),
    onError: (e: Error) => toast.error(e.message),
  });
  if (!f) return <Loading />;
  return (
    <Card>
      <CardContent className="space-y-3 p-4 text-sm">
        <ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-xs">
          <li>Telegram’da @BotFather → /newbot → tokenni nusxalang.</li>
          <li>
            Botni guruhga qo‘shing (yoki botga /start yozing), chat ID ni @userinfobot orqali oling
            (guruh ID “-100…” bilan boshlanadi).
          </li>
          <li>Saqlang va “Sinov” bosing.</li>
        </ol>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Bot tokeni">
            <TextInput
              value={f.telegram_bot_token ?? ''}
              onChange={(e) => setF({ ...f, telegram_bot_token: e.target.value })}
              placeholder="123456:ABC…"
            />
          </Field>
          <Field label="Chat ID">
            <TextInput
              value={f.telegram_chat_id ?? ''}
              onChange={(e) => setF({ ...f, telegram_chat_id: e.target.value })}
            />
          </Field>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!!f.telegram_daily}
              onChange={(e) => setF({ ...f, telegram_daily: e.target.checked })}
            />{' '}
            Har kuni xulosa yuborish
          </label>
          <Field label="Soat (Toshkent)">
            <NumInput
              value={String(f.telegram_hour ?? 21)}
              onChange={(e) => setF({ ...f, telegram_hour: e.target.value })}
            />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button disabled={save.isPending} onClick={() => save.mutate()}>
            Saqlash
          </Button>
          <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>
            Sinov xabari
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function Desktop() {
  const apk = `${window.location.origin}/download/CLARY-Sklad.apk`;
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 text-sm md:flex-row">
          <div className="flex-1 space-y-3">
            <div className="flex items-center gap-2 font-medium">
              <Smartphone className="h-5 w-5" /> CLARY Sklad — Android telefon ilovasi
            </div>
            <ul className="text-muted-foreground list-disc space-y-1 pl-5">
              <li>
                Kamera bilan shtrix-kod/QR/DataMatrix o‘qish — kirim, inventarizatsiya, ko‘chirish.
              </li>
              <li>
                Har bir mahsulot SURATI bilan: kirimda qutidagi tovar ko‘z bilan solishtiriladi;
                telefonda surat olib darhol katalogga qo‘yiladi.
              </li>
              <li>
                Suratlar serverda saqlanadi va har bir telefonda ham to‘planadi — ombor ichida
                internet bo‘lmasa ham ko‘rinadi. Kirim navbatga yoziladi va internet kelganda o‘zi
                yuboriladi.
              </li>
              <li>Nakladnoy/dalolatnoma suratini hujjatga biriktirish.</li>
            </ul>
            <Button asChild>
              <a href="/download/CLARY-Sklad.apk">
                <Download className="h-4 w-4" /> Yuklab olish (Android APK)
              </a>
            </Button>
            <p className="text-muted-foreground text-xs">
              Telefonda “Noma’lum manbalardan o‘rnatish”ga ruxsat bering. Kirish — shu saytdagi
              email/parol yoki Google. Android 7.0+.
            </p>
          </div>
          <div className="flex flex-col items-center gap-2 rounded-lg border p-3">
            <QRCodeSVG value={apk} size={148} level="M" marginSize={0} />
            <span className="text-muted-foreground text-xs">Telefon kamerasi bilan skanerlang</span>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="space-y-3 p-4 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <Monitor className="h-5 w-5" /> CLARY Sklad — Windows desktop ilova
          </div>
          <ul className="text-muted-foreground list-disc space-y-1 pl-5">
            <li>
              Chek va yorliqlar so‘rovsiz (oynasiz) to‘g‘ridan printerga chiqadi: 58/80 mm termal,
              Xprinter/TSC label (TSPL), kirill va QR buzilmaydi.
            </li>
            <li>Interfeys serverdan yuklanadi — sayt yangilansa desktop ham darhol yangilanadi.</li>
            <li>USB/Bluetooth skaner, pul qutisi (printer orqali) ishlaydi.</li>
          </ul>
          <Button asChild>
            <a href="/download/CLARY-Sklad-setup.exe">
              <Download className="h-4 w-4" /> Yuklab olish (Windows)
            </a>
          </Button>
          <p className="text-muted-foreground text-xs">
            O‘rnatgach: Sozlamalar → Bu qurilma → Chek printeri: “Desktop ilova” va printerni
            tanlang → Saqlash → Sinov cheki.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
