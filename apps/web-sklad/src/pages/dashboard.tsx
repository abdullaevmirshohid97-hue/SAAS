import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Bot, Package, ShoppingCart } from 'lucide-react';
import { Button, Card, CardContent } from '@clary/ui-web';

import { ErrorText, Loading, PageHeader, Stat } from '../components/ui';
import { http, type Row } from '../lib/api';
import { useApp } from '../lib/ctx';
import { dateOnly, fmt, money, qty } from '../lib/format';

/** Bosh sahifa: bugun/oy, ombor qiymati, qarzlar, ogohlantirishlar, 14 kunlik grafik. */
export default function DashboardPage() {
  const { ctx, can } = useApp();
  const q = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => http.get<Row>('/dashboard'),
    refetchInterval: 60_000,
  });
  const d = q.data;
  const max = Math.max(1, ...((d?.series ?? []) as Row[]).map((s) => Number(s.revenue)));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bosh sahifa"
        subtitle={`${ctx.settings.company_name || ctx.tenant.name} · ${dateOnly(ctx.today)}`}
        actions={
          <>
            {can('pos.sell') && (
              <Button asChild>
                <Link to="/pos">
                  <ShoppingCart className="h-4 w-4" /> Kassa
                </Link>
              </Button>
            )}
            {can('docs.receipt') && (
              <Button asChild variant="outline">
                <Link to="/documents?new=receipt">
                  <ArrowLeftRight className="h-4 w-4" /> Kirim
                </Link>
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/robot">
                <Bot className="h-4 w-4" /> Robot
              </Link>
            </Button>
          </>
        }
      />
      {q.isLoading ? (
        <Loading />
      ) : q.isError ? (
        <ErrorText error={q.error} />
      ) : d ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Bugungi sotuv"
              value={money(d.today.revenue)}
              hint={`${d.today.count} ta chek`}
            />
            {d.today.profit !== undefined && (
              <Stat
                label="Bugungi yalpi foyda"
                value={money(d.today.profit)}
                tone={d.today.profit < 0 ? 'bad' : undefined}
              />
            )}
            <Stat
              label="Oy boshidan"
              value={money(d.month.revenue)}
              hint={d.month.profit !== undefined ? `foyda ${fmt(d.month.profit)}` : undefined}
            />
            {d.stock.value !== undefined && (
              <Stat
                label="Ombor qiymati (tannarx)"
                value={money(d.stock.value)}
                hint={`${d.stock.skus} ta pozitsiya`}
              />
            )}
            {d.receivable && (
              <Stat
                label="Debitorlar (bizga qarz)"
                value={money(d.receivable.total)}
                hint={`${d.receivable.count} ta xaridor`}
                tone={d.receivable.total > 0 ? 'warn' : undefined}
              />
            )}
            {d.payable && (
              <Stat
                label="Yetkazib beruvchilarga qarz"
                value={money(d.payable.total)}
                hint={`${d.payable.count} ta`}
              />
            )}
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardContent className="p-4">
                <div className="mb-3 text-sm font-medium">So‘nggi 14 kun sotuvi</div>
                <div className="flex h-40 items-end gap-1">
                  {(d.series as Row[]).map((s) => (
                    <div key={s.date} className="group flex flex-1 flex-col items-center gap-1">
                      <div
                        className="bg-primary/80 group-hover:bg-primary w-full rounded-t"
                        style={{ height: `${Math.max(2, (Number(s.revenue) / max) * 140)}px` }}
                        title={`${dateOnly(s.date)}: ${fmt(s.revenue)}${s.profit !== undefined ? ` · foyda ${fmt(s.profit)}` : ''}`}
                      />
                      <span className="text-muted-foreground text-[10px]">{s.date.slice(8)}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-2 p-4 text-sm">
                <div className="mb-1 flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4 text-amber-500" /> Diqqat
                </div>
                <Alert to="/stock?filter=low" n={d.stock.low} text="ta mahsulot kam qoldi" />
                <Alert
                  to="/stock?filter=expiring"
                  n={d.stock.expiring}
                  text="ta partiya muddati yaqin"
                />
                <Alert
                  to="/stock?filter=expiring"
                  n={d.stock.expired}
                  text="ta partiya muddati o‘tgan"
                  bad
                />
                <Alert
                  to="/documents?status=in_transit"
                  n={d.pending.in_transit}
                  text="ta ko‘chirish yo‘lda"
                />
                <Alert
                  to="/documents?status=draft"
                  n={d.pending.drafts}
                  text="ta qoralama hujjat"
                />
                <Alert to="/sales" n={d.pending.reserved} text="ta band qilingan buyurtma" />
                <Alert to="/cash" n={d.pending.open_shifts} text="ta ochiq smena" />
                {!d.stock.low &&
                !d.stock.expiring &&
                !d.stock.expired &&
                !d.pending.in_transit &&
                !d.pending.drafts ? (
                  <p className="text-muted-foreground">Hammasi joyida ✓</p>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardContent className="p-4">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                  <Package className="h-4 w-4" /> Top mahsulotlar (7 kun)
                </div>
                {(d.top as Row[]).length === 0 ? (
                  <p className="text-muted-foreground text-sm">Hali sotuv yo‘q</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {(d.top as Row[]).map((t) => (
                      <li key={t.id} className="flex justify-between py-1.5">
                        <span className="truncate">{t.name}</span>
                        <span className="tabular-nums">
                          {qty(t.qty)} · <b>{fmt(t.revenue)}</b>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            {d.cash && (
              <Card>
                <CardContent className="p-4">
                  <div className="mb-2 text-sm font-medium">Kassa qoldiqlari</div>
                  <ul className="divide-y text-sm">
                    {(d.cash as Row[]).map((a) => (
                      <li key={a.id} className="flex justify-between py-1.5">
                        <span>{a.name}</span>
                        <b className="tabular-nums">
                          {fmt(a.balance)} {a.currency === 'UZS' ? '' : a.currency}
                        </b>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

function Alert({ to, n, text, bad }: { to: string; n: number; text: string; bad?: boolean }) {
  if (!n) return null;
  return (
    <Link to={to} className="hover:bg-muted flex items-center justify-between rounded px-2 py-1">
      <span>
        <b className={bad ? 'text-rose-600' : 'text-amber-600'}>{n}</b> {text}
      </span>
      <span className="text-muted-foreground">→</span>
    </Link>
  );
}
