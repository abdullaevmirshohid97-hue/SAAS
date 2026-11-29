import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
} from '@clary/ui-web';
import { Mail, MessageSquare, Phone, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { api } from '@/lib/api';

type Lead = {
  id: string;
  full_name: string;
  email: string | null; // instant_demo lidlarida email yo'q
  phone: string | null;
  clinic_name: string | null;
  message: string | null;
  source: string | null;
  status: string;
  notes: string | null;
  assigned_to: string | null;
  created_at: string;
  // Instant demo lidining demo klinikasi — xabar shu yerga yetkaziladi.
  clinic_id?: string | null;
  // Yuborilgan xabarlar holati (jami / yetkazilgan / o'qilgan).
  messages?: { total: number; delivered: number; read: number };
};

// Xabar holati — messenjerlardagi kabi: yozildi → yetkazildi → o'qildi.
function messageState(m?: { total: number; delivered: number; read: number }) {
  if (!m || m.total === 0) return null;
  if (m.read > 0) return { label: 'O‘qildi', mark: '✓✓', tone: 'text-emerald-600' };
  if (m.delivered > 0) return { label: 'Yetkazildi', mark: '✓✓', tone: 'text-muted-foreground' };
  return { label: 'Kutmoqda', mark: '✓', tone: 'text-amber-600' };
}

const STATUSES = [
  { value: 'all', label: 'Barchasi' },
  { value: 'new', label: 'Yangi', tone: 'info' },
  { value: 'contacted', label: 'Qayta aloqada', tone: 'warning' },
  { value: 'qualified', label: 'Tasdiqlangan', tone: 'success' },
  { value: 'converted', label: 'Mijoz bo‘ldi', tone: 'success' },
  { value: 'lost', label: 'Yo‘qotilgan', tone: 'destructive' },
] as const;

const STATUS_TONE: Record<string, 'info' | 'warning' | 'success' | 'destructive' | 'default'> = {
  new: 'info',
  contacted: 'warning',
  qualified: 'success',
  converted: 'success',
  lost: 'destructive',
};

type LeadsTab = 'sales' | 'site' | 'newsletter';

// ── A1: real-time kuzatuv ────────────────────────────────────────────────────
// Har 30 soniyada avto-yangilanish + "oxirgi ko'rilgan" vaqt localStorage'da.
// Badge = shu vaqtdan keyin kelgan lidlar soni; ko'rilgan tab avtomatik nolga
// tushadi, jadvalda esa yangi qatorlar sessiya davomida belgilanib turadi.
const LEADS_REFETCH_MS = 30_000;
const SEEN_KEYS = {
  sales: 'clary.admin.leads.seen.sales',
  site: 'clary.admin.leads.seen.site',
} as const;

function getSeen(key: string): number {
  try {
    const v = localStorage.getItem(key);
    return v ? Number(v) : 0;
  } catch {
    return 0;
  }
}

function markSeen(key: string) {
  try {
    localStorage.setItem(key, String(Date.now()));
  } catch {
    /* localStorage yo'q bo'lsa e'tiborsiz */
  }
}

function countNew(rows: Array<{ created_at: string }>, seen: number): number {
  // Birinchi ochilishда (seen yo'q) hammasini "yangi" deb bosmaymiz.
  if (!seen) return 0;
  return rows.filter((r) => new Date(r.created_at).getTime() > seen).length;
}

// ---------------------------------------------------------------------------
// Lidlarni o'chirish — tasdiq oynasi va tanlash (bitta / tanlanganlar)
// ---------------------------------------------------------------------------
function ConfirmDeleteDialog({
  count,
  pending,
  onConfirm,
  onClose,
}: {
  count: number;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {count === 1 ? 'Lidni o‘chirish' : `${count} ta lidni o‘chirish`}
          </DialogTitle>
          <DialogDescription>
            Butunlay o‘chiriladi (yozilgan xabarlari bilan birga) va qaytarib bo‘lmaydi.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Bekor qilish
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            <Trash2 className="mr-1.5 h-4 w-4" />
            {pending ? 'O‘chirilmoqda…' : 'O‘chirish'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Jadvaldagi belgilangan qatorlar (ro'yxat yangilansa — yo'q bo'lganlari tushadi). */
function usePicked(visibleIds: string[]) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const key = visibleIds.join(',');
  useEffect(() => {
    setPicked((prev) => {
      const next = new Set([...prev].filter((id) => visibleIds.includes(id)));
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const allPicked = visibleIds.length > 0 && visibleIds.every((id) => picked.has(id));
  return {
    picked,
    allPicked,
    toggle: (id: string) =>
      setPicked((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    toggleAll: () => setPicked(allPicked ? new Set() : new Set(visibleIds)),
    clear: () => setPicked(new Set()),
  };
}

function BulkDeleteBar({
  count,
  onDelete,
  onClear,
}: {
  count: number;
  onDelete: () => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="bg-destructive/5 border-destructive/30 flex items-center justify-between rounded-md border px-3 py-2 text-sm">
      <span>
        <b>{count}</b> ta lid tanlandi
      </span>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={onClear}>
          Bekor qilish
        </Button>
        <Button variant="destructive" size="sm" onClick={onDelete}>
          <Trash2 className="mr-1.5 h-4 w-4" /> O‘chirish
        </Button>
      </div>
    </div>
  );
}

export function LeadsPage() {
  const [tab, setTab] = useState<LeadsTab>('sales');
  // Bolalar markSeen qilganda badge'lar qayta hisoblansin.
  const [seenVersion, setSeenVersion] = useState(0);
  const bumpSeen = () => setSeenVersion((v) => v + 1);

  // Badge uchun feed'lar — bolalarning default querylari bilan bir xil kalit,
  // shuning uchun cache ulashiladi (qo'shimcha so'rov ketmaydi).
  const salesFeed = useQuery({
    queryKey: ['admin', 'leads', { status: 'all', q: '' }],
    queryFn: () => api.admin.listLeads({ limit: 100 }),
    refetchInterval: LEADS_REFETCH_MS,
    refetchOnWindowFocus: true,
  });
  const siteFeed = useQuery({
    queryKey: ['admin', 'site-leads', { q: '' }],
    queryFn: () => api.admin.listSiteLeads({ limit: 200 }),
    refetchInterval: LEADS_REFETCH_MS,
    refetchOnWindowFocus: true,
  });

  // Sarlavhadagi "jami" uchun — `total` server hisobi (ro'yxat cheklovidan
  // qat'i nazar to'g'ri), bo'lmasa yuklangan qatorlar soni.
  const salesTotal = salesFeed.data?.total ?? (salesFeed.data?.items ?? []).length;
  const siteTotal = siteFeed.data?.total ?? (siteFeed.data?.data ?? []).length;

  void seenVersion; // getSeen o'qishlari shu state orqali yangilanadi
  const newCounts: Record<LeadsTab, number> = {
    sales: countNew((salesFeed.data?.items ?? []) as Lead[], getSeen(SEEN_KEYS.sales)),
    site: countNew((siteFeed.data?.data ?? []) as SiteLead[], getSeen(SEEN_KEYS.site)),
    newsletter: 0,
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Sotuv lidlari</h1>
          {/* JAMI ataylab ko'rsatiladi. Lidlar ikki jadvalda (murojaatlar va
              sayt lidlari) va ular alohida yorliqlarda turadi — Telegram boti
              esa ikkalasini qo'shib ogohlantiradi. Jami yozilmasa, bot "16 ta"
              deydi-yu, bu yerda 12 ta ko'rinib, qaysi biri to'g'riligi
              noaniq bo'lib qoladi (2026-08-12 dagi savol). */}
          <p className="text-muted-foreground text-sm">
            Jami <b className="text-foreground">{salesTotal + siteTotal}</b> ta — murojaatlar{' '}
            {salesTotal}, sayt lidlari {siteTotal}. Har 30 soniyada yangilanadi.
          </p>
        </div>
        <div className="bg-muted/30 inline-flex rounded-md border p-0.5">
          {(
            [
              { id: 'sales', label: 'Murojaatlar' },
              { id: 'site', label: 'Sayt lidlari' },
              { id: 'newsletter', label: 'Obunachilar' },
            ] as const
          ).map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={
                'rounded-sm px-3 py-1.5 text-sm transition-colors ' +
                (tab === id
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground')
              }
            >
              {label}
              {newCounts[id] > 0 && (
                <span className="ml-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold leading-4 text-white">
                  +{newCounts[id]}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {tab === 'sales' && <SalesLeadsTab onSeen={bumpSeen} />}
      {tab === 'site' && <SiteLeadsTab onSeen={bumpSeen} />}
      {tab === 'newsletter' && <NewsletterTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Murojaatlar — sales_leads (kontakt + demo formalar)
// ---------------------------------------------------------------------------
function SalesLeadsTab({ onSeen }: { onSeen: () => void }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<string>('all');
  const [source, setSource] = useState<string>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Lead | null>(null);

  // Tab ochilгандаги "oxirgi ko'rilgan" — sessiya davomida yangi qatorlarni
  // belgilash uchun muzlatib olamiz; keyin seen'ni yangilaymiz (badge nolga tushadi).
  const prevSeenRef = useRef(getSeen(SEEN_KEYS.sales));

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'leads', { status, q }],
    queryFn: () =>
      api.admin.listLeads({
        status: status === 'all' ? undefined : status,
        q: q || undefined,
        limit: 100,
      }),
    refetchInterval: LEADS_REFETCH_MS,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (data) {
      markSeen(SEEN_KEYS.sales);
      onSeen();
    }
  }, [data, onSeen]);

  const isNewRow = (l: Lead) =>
    prevSeenRef.current > 0 && new Date(l.created_at).getTime() > prevSeenRef.current;

  // Manba filtri (contact_form/demo_form) client tomonida — ro'yxat 100 tagacha.
  const items = ((data?.items ?? []) as Lead[]).filter(
    (l) => source === 'all' || l.source === source,
  );
  const total = data?.total ?? 0;

  const sel = usePicked(items.map((l) => l.id));
  const [toDelete, setToDelete] = useState<string[] | null>(null);
  const deleteMut = useMutation({
    mutationFn: (ids: string[]) => api.admin.deleteLeads(ids),
    onSuccess: (r) => {
      toast.success(`${r.deleted} ta lid o‘chirildi`);
      setToDelete(null);
      setSelected(null);
      sel.clear();
      qc.invalidateQueries({ queryKey: ['admin', 'leads'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <div className="text-muted-foreground text-right text-sm">
        Jami: <span className="text-foreground font-semibold">{total}</span>
      </div>

      {/* Filtrlar */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="text-muted-foreground absolute left-2.5 top-2.5 h-4 w-4" />
            <Input
              className="pl-8"
              placeholder="Ism, email, telefon yoki klinika..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="bg-background h-9 rounded-md border px-3 text-sm"
          >
            {STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="bg-background h-9 rounded-md border px-3 text-sm"
          >
            <option value="all">Barcha manbalar</option>
            <option value="contact_form">Kontakt forma</option>
            <option value="demo_form">Demo so‘rov</option>
            <option value="instant_demo">Instant demo (1-klik)</option>
          </select>
        </CardContent>
      </Card>

      <BulkDeleteBar
        count={sel.picked.size}
        onDelete={() => setToDelete([...sel.picked])}
        onClear={sel.clear}
      />

      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b text-left">
              <tr>
                <th className="w-8 p-3">
                  <input
                    type="checkbox"
                    aria-label="Hammasini tanlash"
                    checked={sel.allPicked}
                    onChange={sel.toggleAll}
                  />
                </th>
                <th className="p-3">Ism</th>
                <th className="p-3">Aloqa</th>
                <th className="p-3">Klinika</th>
                {/* Mavzu — lid nima yozgani. Ilgari faqat batafsil oynada
                    ko'rinardi, ro'yxatdan "bu kim nima so'ragan" bilib
                    bo'lmasdi va shu sabab lidlar e'tibordan chetda qolardi. */}
                <th className="p-3">Mavzu</th>
                <th className="p-3">Manba</th>
                <th className="p-3">Holat</th>
                {/* Yozgan xabaringiz mijozga yetib bordimi va o'qildimi —
                    kartochkani ochmasdan ko'rinib tursin. */}
                <th className="p-3">Xabar</th>
                <th className="p-3">Sana</th>
              </tr>
            </thead>
            <tbody>
              {items.map((l) => (
                <tr
                  key={l.id}
                  className={
                    'hover:bg-accent/50 cursor-pointer border-b last:border-0 ' +
                    (isNewRow(l) ? 'bg-emerald-500/5' : '')
                  }
                  onClick={() => setSelected(l)}
                >
                  <td className="p-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label="Tanlash"
                      checked={sel.picked.has(l.id)}
                      onChange={() => sel.toggle(l.id)}
                    />
                  </td>
                  <td className="p-3 font-medium">
                    {l.full_name}
                    {isNewRow(l) && (
                      <span className="ml-2 inline-flex items-center rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600">
                        Yangi
                      </span>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-col gap-0.5 text-xs">
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3 w-3" />
                        {l.email ?? '—'}
                      </span>
                      {l.phone && (
                        <span className="text-muted-foreground inline-flex items-center gap-1">
                          <Phone className="h-3 w-3" />
                          {l.phone}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3">{l.clinic_name ?? '—'}</td>
                  <td
                    className="text-muted-foreground max-w-[240px] truncate p-3 text-xs"
                    title={l.message ?? ''}
                  >
                    {l.message?.trim() ? l.message : '—'}
                  </td>
                  <td className="text-muted-foreground p-3 text-xs">{l.source ?? '—'}</td>
                  <td className="p-3">
                    <Badge variant={STATUS_TONE[l.status] ?? 'default'}>
                      {STATUSES.find((s) => s.value === l.status)?.label ?? l.status}
                    </Badge>
                  </td>
                  <td className="p-3 text-xs">
                    {(() => {
                      const st = messageState(l.messages);
                      if (!st) return <span className="text-muted-foreground">—</span>;
                      return (
                        <span className={`inline-flex items-center gap-1 ${st.tone}`}>
                          <span className="font-bold">{st.mark}</span>
                          {st.label}
                          {(l.messages?.total ?? 0) > 1 && (
                            <span className="text-muted-foreground">({l.messages?.total})</span>
                          )}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="text-muted-foreground p-3 text-xs">
                    {new Date(l.created_at).toLocaleString('uz-UZ', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                </tr>
              ))}
              {isLoading && (
                <tr>
                  <td colSpan={9} className="text-muted-foreground p-8 text-center text-sm">
                    Yuklanmoqda…
                  </td>
                </tr>
              )}
              {isError && (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-sm">
                    <span className="text-destructive">
                      Yuklashda xatolik: {(error as Error)?.message ?? 'server xatosi'}
                    </span>
                    <Button variant="outline" size="sm" className="ml-3" onClick={() => refetch()}>
                      Qayta urinish
                    </Button>
                  </td>
                </tr>
              )}
              {!isLoading && !isError && items.length === 0 && (
                <tr>
                  <td colSpan={9} className="text-muted-foreground p-8 text-center text-sm">
                    Lead topilmadi
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {selected && (
        <LeadDetailDialog
          lead={selected}
          onClose={() => setSelected(null)}
          onDelete={() => setToDelete([selected.id])}
        />
      )}
      {toDelete && (
        <ConfirmDeleteDialog
          count={toDelete.length}
          pending={deleteMut.isPending}
          onConfirm={() => deleteMut.mutate(toDelete)}
          onClose={() => setToDelete(null)}
        />
      )}
    </div>
  );
}

function LeadDetailDialog({
  lead,
  onClose,
  onDelete,
}: {
  lead: Lead;
  onClose: () => void;
  onDelete: () => void;
}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState(lead.status);
  const [notes, setNotes] = useState(lead.notes ?? '');

  const saveMut = useMutation({
    mutationFn: () => api.admin.updateLead(lead.id, { status, notes }),
    onSuccess: () => {
      toast.success('Saqlandi');
      qc.invalidateQueries({ queryKey: ['admin', 'leads'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{lead.full_name}</DialogTitle>
          <DialogDescription>
            {[lead.email, lead.phone, lead.clinic_name].filter(Boolean).join(' · ') || '—'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {lead.message && (
            <div className="bg-muted/30 whitespace-pre-wrap rounded-md border p-3 text-sm">
              {lead.message}
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Holat</Label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="bg-background h-9 w-full rounded-md border px-3 text-sm"
            >
              {STATUSES.filter((s) => s.value !== 'all').map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>Izoh (ichki)</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Mijoz bilan suhbat haqida eslatma..."
            />
          </div>
          <div className="text-muted-foreground text-xs">
            Manba: <span className="font-medium">{lead.source ?? '—'}</span> · Kelgan:{' '}
            {new Date(lead.created_at).toLocaleString('uz-UZ')}
          </div>

          <LeadMessenger lead={lead} />
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            className="text-destructive hover:text-destructive mr-auto"
            onClick={onDelete}
          >
            <Trash2 className="mr-1.5 h-4 w-4" /> O‘chirish
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Yopish
          </Button>
          {lead.email && (
            <a
              href={`mailto:${lead.email}`}
              className="bg-background hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium"
            >
              <Mail className="h-4 w-4" />
              Email yozish
            </a>
          )}
          <Button disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
            Saqlash
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Mijozga xabar — u demo klinikasiga kirganda bloklovchi modal bo'lib ochiladi.
// Demo 24 soatda o'chgani uchun xabar lidda saqlanadi: demo tirik bo'lsa darhol,
// aks holda mijoz keyingi demo ochganda avtomatik yetkaziladi.
// ---------------------------------------------------------------------------
function LeadMessenger({ lead }: { lead: Lead }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('Clary jamoasidan');
  const [body, setBody] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'lead-messages', lead.id],
    queryFn: () => api.admin.listLeadMessages(lead.id),
    // Kartochka ochiq turganda "yetkazildi → o'qildi" o'zgarishi jonli ko'rinsin.
    refetchInterval: 15_000,
  });

  const sendMut = useMutation({
    mutationFn: () =>
      api.admin.sendLeadMessage(lead.id, { title: title.trim(), body: body.trim() }),
    onSuccess: (r) => {
      toast.success(
        r.delivered
          ? 'Yuborildi — mijoz demo klinikasida darhol ko‘radi'
          : 'Saqlandi — mijoz keyingi demo ochganda ochiladi',
      );
      setBody('');
      qc.invalidateQueries({ queryKey: ['admin', 'lead-messages', lead.id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const canSend = title.trim().length >= 2 && body.trim().length >= 2 && !!data?.can_deliver_later;

  return (
    <div className="space-y-2 border-t pt-3">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <MessageSquare className="h-4 w-4" />
        Mijozga xabar
      </div>

      {isLoading ? (
        <p className="text-muted-foreground text-xs">Yuklanmoqda…</p>
      ) : !data?.can_deliver_later ? (
        <p className="text-destructive text-xs">
          Bu lidda telefon raqami yo‘q — mijozni demo ichida tanib bo‘lmaydi, xabar yuborilmaydi.
        </p>
      ) : data.demo_live ? (
        <p className="text-xs text-emerald-600">
          Demo klinikasi faol
          {data.demo_expires_at &&
            ` (${new Date(data.demo_expires_at).toLocaleString('uz-UZ')} gacha)`}{' '}
          — xabar darhol ochiladi.
        </p>
      ) : (
        <p className="text-muted-foreground text-xs">
          Demo yopilgan. Xabar saqlanadi va mijoz keyingi demo ochganda avtomatik ochiladi.
        </p>
      )}

      <Input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Sarlavha"
        maxLength={120}
      />
      <Textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        maxLength={1000}
        placeholder="Masalan: Assalomu alaykum! Demo bo‘yicha savollaringiz bo‘lsa, +998 77 041 40 20 ga qo‘ng‘iroq qiling — tarifni siz uchun moslashtiramiz."
      />
      <Button
        size="sm"
        className="w-full"
        disabled={!canSend || sendMut.isPending}
        onClick={() => sendMut.mutate()}
      >
        {sendMut.isPending ? 'Yuborilmoqda…' : 'Xabarni yuborish'}
      </Button>

      {(data?.items.length ?? 0) > 0 && (
        <div className="space-y-1.5 pt-1">
          {data!.items.map((m) => (
            <div key={m.id} className="bg-muted/20 rounded-md border p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{m.title}</span>
                <Badge
                  variant={m.read_at ? 'success' : m.delivered_at ? 'info' : 'warning'}
                  title={
                    m.read_at
                      ? 'Mijoz oynani ochib, "Tushundim" bosgan'
                      : m.delivered_at
                        ? 'Demo klinikaga qo‘yildi — mijoz hali ochmagan'
                        : 'Mijoz demo ochganda yetkaziladi'
                  }
                >
                  {m.read_at ? '✓✓ O‘qildi' : m.delivered_at ? '✓✓ Yetkazildi' : '✓ Kutmoqda'}
                </Badge>
              </div>
              <p className="text-muted-foreground mt-0.5 line-clamp-3 whitespace-pre-wrap">
                {m.body}
              </p>
              {/* Har bosqichning aniq vaqti — "qachon yetdi, qancha turib o'qidi"
                  degan savol sotuvda muhim. */}
              <div className="text-muted-foreground mt-1 space-y-0.5 text-[10px]">
                <div>Yozildi: {new Date(m.created_at).toLocaleString('uz-UZ')}</div>
                {m.delivered_at && (
                  <div>Yetkazildi: {new Date(m.delivered_at).toLocaleString('uz-UZ')}</div>
                )}
                {m.read_at && (
                  <div className="font-medium text-emerald-600">
                    O‘qildi: {new Date(m.read_at).toLocaleString('uz-UZ')}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sayt lidlari — `leads` jadvali (footer obuna, exit-intent modal).
// Ilgari admin UI'da umuman ko'rinmas edi.
// ---------------------------------------------------------------------------
type SiteLead = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  clinic_name: string | null;
  message: string | null;
  source: string;
  status: string;
  notes: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
  created_at: string;
};

const SITE_SOURCES: Record<string, string> = {
  newsletter: 'Obuna (footer)',
  'exit-intent': 'Exit-intent',
  exit_intent: 'Exit-intent',
};

function SiteLeadsTab({ onSeen }: { onSeen: () => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<SiteLead | null>(null);

  const prevSeenRef = useRef(getSeen(SEEN_KEYS.site));

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['admin', 'site-leads', { q }],
    queryFn: () => api.admin.listSiteLeads({ q: q || undefined, limit: 200 }),
    refetchInterval: LEADS_REFETCH_MS,
    refetchOnWindowFocus: true,
  });
  const items = data?.data ?? [];

  useEffect(() => {
    if (data) {
      markSeen(SEEN_KEYS.site);
      onSeen();
    }
  }, [data, onSeen]);

  const isNewRow = (l: { created_at: string }) =>
    prevSeenRef.current > 0 && new Date(l.created_at).getTime() > prevSeenRef.current;

  const saveMut = useMutation({
    mutationFn: ({ id, status, notes }: { id: string; status: string; notes: string }) =>
      api.admin.updateSiteLead(id, { status, notes }),
    onSuccess: () => {
      toast.success('Saqlandi');
      qc.invalidateQueries({ queryKey: ['admin', 'site-leads'] });
      setSelected(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sel = usePicked(items.map((l) => l.id));
  const [toDelete, setToDelete] = useState<string[] | null>(null);
  const deleteMut = useMutation({
    mutationFn: (ids: string[]) => api.admin.deleteSiteLeads(ids),
    onSuccess: (r) => {
      toast.success(`${r.deleted} ta lid o‘chirildi`);
      setToDelete(null);
      setSelected(null);
      sel.clear();
      qc.invalidateQueries({ queryKey: ['admin', 'site-leads'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="text-muted-foreground absolute left-2.5 top-2.5 h-4 w-4" />
            <Input
              className="pl-8"
              placeholder="Ism, email, telefon yoki klinika..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="text-muted-foreground text-sm">
            Jami: <span className="text-foreground font-semibold">{data?.total ?? 0}</span>
          </div>
        </CardContent>
      </Card>

      <BulkDeleteBar
        count={sel.picked.size}
        onDelete={() => setToDelete([...sel.picked])}
        onClear={sel.clear}
      />

      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b text-left">
              <tr>
                <th className="w-8 p-3">
                  <input
                    type="checkbox"
                    aria-label="Hammasini tanlash"
                    checked={sel.allPicked}
                    onChange={sel.toggleAll}
                  />
                </th>
                <th className="p-3">Aloqa</th>
                <th className="p-3">Manba</th>
                <th className="p-3">UTM</th>
                <th className="p-3">Holat</th>
                <th className="p-3">Sana</th>
              </tr>
            </thead>
            <tbody>
              {items.map((l) => (
                <tr
                  key={l.id}
                  className={
                    'hover:bg-accent/50 cursor-pointer border-b last:border-0 ' +
                    (isNewRow(l) ? 'bg-emerald-500/5' : '')
                  }
                  onClick={() => setSelected(l as SiteLead)}
                >
                  <td className="p-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label="Tanlash"
                      checked={sel.picked.has(l.id)}
                      onChange={() => sel.toggle(l.id)}
                    />
                  </td>
                  <td className="p-3">
                    <div className="font-medium">
                      {l.name ?? l.email ?? l.phone ?? '—'}
                      {isNewRow(l) && (
                        <span className="ml-2 inline-flex items-center rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600">
                          Yangi
                        </span>
                      )}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {[l.email, l.phone, l.clinic_name].filter(Boolean).join(' · ')}
                    </div>
                  </td>
                  <td className="p-3">
                    <Badge variant="outline">{SITE_SOURCES[l.source] ?? l.source}</Badge>
                  </td>
                  <td className="text-muted-foreground p-3 text-xs">
                    {[l.utm_source, l.utm_campaign].filter(Boolean).join(' / ') || '—'}
                  </td>
                  <td className="p-3">
                    <Badge variant={STATUS_TONE[l.status] ?? 'default'}>
                      {STATUSES.find((s) => s.value === l.status)?.label ?? l.status}
                    </Badge>
                  </td>
                  <td className="text-muted-foreground p-3 text-xs">
                    {new Date(l.created_at).toLocaleString('uz-UZ', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                </tr>
              ))}
              {isLoading && (
                <tr>
                  <td colSpan={6} className="text-muted-foreground p-8 text-center text-sm">
                    Yuklanmoqda…
                  </td>
                </tr>
              )}
              {isError && (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sm">
                    <span className="text-destructive">
                      Yuklashda xatolik: {(error as Error)?.message ?? 'server xatosi'}
                    </span>
                    <Button variant="outline" size="sm" className="ml-3" onClick={() => refetch()}>
                      Qayta urinish
                    </Button>
                  </td>
                </tr>
              )}
              {!isLoading && !isError && items.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-muted-foreground p-8 text-center text-sm">
                    Sayt lidlari topilmadi
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {selected && (
        <SiteLeadDialog
          lead={selected}
          saving={saveMut.isPending}
          onSave={(status, notes) => saveMut.mutate({ id: selected.id, status, notes })}
          onClose={() => setSelected(null)}
          onDelete={() => setToDelete([selected.id])}
        />
      )}
      {toDelete && (
        <ConfirmDeleteDialog
          count={toDelete.length}
          pending={deleteMut.isPending}
          onConfirm={() => deleteMut.mutate(toDelete)}
          onClose={() => setToDelete(null)}
        />
      )}
    </div>
  );
}

function SiteLeadDialog({
  lead,
  saving,
  onSave,
  onClose,
  onDelete,
}: {
  lead: SiteLead;
  saving: boolean;
  onSave: (status: string, notes: string) => void;
  onClose: () => void;
  onDelete: () => void;
}) {
  const [status, setStatus] = useState(lead.status);
  const [notes, setNotes] = useState(lead.notes ?? '');

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{lead.name ?? lead.email ?? lead.phone ?? 'Sayt lidi'}</DialogTitle>
          <DialogDescription>
            {[lead.email, lead.phone, lead.clinic_name].filter(Boolean).join(' · ') || '—'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {lead.message && (
            <div className="bg-muted/30 whitespace-pre-wrap rounded-md border p-3 text-sm">
              {lead.message}
            </div>
          )}
          <div className="space-y-1.5">
            <Label>Holat</Label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="bg-background h-9 w-full rounded-md border px-3 text-sm"
            >
              {STATUSES.filter((s) => s.value !== 'all').map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>Izoh (ichki)</Label>
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
          </div>
          <div className="text-muted-foreground text-xs">
            Manba: <span className="font-medium">{SITE_SOURCES[lead.source] ?? lead.source}</span> ·{' '}
            Kelgan: {new Date(lead.created_at).toLocaleString('uz-UZ')}
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            className="text-destructive hover:text-destructive mr-auto"
            onClick={onDelete}
          >
            <Trash2 className="mr-1.5 h-4 w-4" /> O‘chirish
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Yopish
          </Button>
          {lead.email && (
            <a
              href={`mailto:${lead.email}`}
              className="bg-background hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium"
            >
              <Mail className="h-4 w-4" /> Email yozish
            </a>
          )}
          <Button disabled={saving} onClick={() => onSave(status, notes)}>
            Saqlash
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Obunachilar — newsletter_subscriptions (ro'yxat + CSV eksport)
// ---------------------------------------------------------------------------
function NewsletterTab() {
  const { data } = useQuery({
    queryKey: ['admin', 'newsletter'],
    queryFn: () => api.admin.listNewsletter(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const items = data ?? [];

  const exportCsv = async () => {
    try {
      const { csv } = await api.admin.newsletterCsv();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `newsletter-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-muted-foreground text-sm">
          Jami obunachilar: <span className="text-foreground font-semibold">{items.length}</span>
        </div>
        <Button size="sm" variant="outline" onClick={exportCsv}>
          CSV yuklab olish
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b text-left">
              <tr>
                <th className="p-3">Email</th>
                <th className="p-3">Til</th>
                <th className="p-3">Manba</th>
                <th className="p-3">Obuna sanasi</th>
                <th className="p-3">Holat</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="p-3 font-medium">{s.email}</td>
                  <td className="text-muted-foreground p-3 text-xs">{s.locale ?? '—'}</td>
                  <td className="text-muted-foreground p-3 text-xs">{s.source ?? '—'}</td>
                  <td className="text-muted-foreground p-3 text-xs">
                    {new Date(s.subscribed_at).toLocaleDateString('uz-UZ')}
                  </td>
                  <td className="p-3">
                    {s.unsubscribed_at ? (
                      <Badge variant="destructive">Chiqib ketgan</Badge>
                    ) : (
                      <Badge variant="success">Faol</Badge>
                    )}
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-muted-foreground p-8 text-center text-sm">
                    Obunachilar yo‘q
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
