import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Package,
  Paperclip,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@clary/ui-web';

import { http } from '../lib/api';
import { useApp } from '../lib/ctx';
import { imageFiles, prepareImage, type MediaRef, type MediaView } from '../lib/image';

// =============================================================================
// Suratlar UI: kichik rasm (ro'yxat/kirim qatori), to'liq ekranda ko'rish,
// mahsulot galereyasi (asosiy surat, qo'shish, o'chirish) va hujjat ilovalari.
// =============================================================================

/** Ro'yxat/kirim qatoridagi kichik rasm. Bosilsa — katta ko'rinish. */
export function Thumb({
  image,
  size = 40,
  className,
  alt = '',
  zoom = true,
}: {
  image?: MediaRef | null;
  size?: number;
  className?: string;
  alt?: string;
  /** false — tugma ichida (masalan, qidiruv natijasi): kattalashtirishsiz oddiy rasm. */
  zoom?: boolean;
}) {
  const [err, setErr] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => setErr(false), [image?.thumb_sha]);
  const box = { width: size, height: size };
  if (!image || err) {
    return (
      <div
        style={box}
        className={cn(
          'bg-muted text-muted-foreground/60 flex shrink-0 items-center justify-center rounded-md',
          className,
        )}
      >
        <Package style={{ width: size * 0.48, height: size * 0.48 }} />
      </div>
    );
  }
  if (!zoom) {
    return (
      <div
        style={box}
        className={cn('shrink-0 overflow-hidden rounded-md border bg-white', className)}
      >
        <img
          src={image.thumb_url}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-cover"
          onError={() => setErr(true)}
        />
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        style={box}
        title="Kattalashtirish"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={cn(
          'hover:ring-primary/40 shrink-0 overflow-hidden rounded-md border bg-white transition hover:ring-2',
          className,
        )}
      >
        <img
          src={image.thumb_url}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-cover"
          onError={() => setErr(true)}
        />
      </button>
      {open && <Lightbox items={[image]} onClose={() => setOpen(false)} title={alt} />}
    </>
  );
}

/** To'liq ekran ko'rish: ←/→ bilan varaqlash, Esc — yopish. */
export function Lightbox({
  items,
  start = 0,
  onClose,
  title,
}: {
  items: Array<Pick<MediaRef, 'url' | 'thumb_url'> & { note?: string | null }>;
  start?: number;
  onClose: () => void;
  title?: ReactNode;
}) {
  const [i, setI] = useState(start);
  const cur = items[i];
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setI((x) => Math.min(items.length - 1, x + 1));
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [items.length, onClose]);
  if (!cur) return null;
  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-black/90 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal
    >
      <div className="flex items-center justify-between p-3 text-sm text-white/80">
        <span className="truncate">
          {title} {items.length > 1 ? `· ${i + 1}/${items.length}` : ''}{' '}
          {cur.note ? `· ${cur.note}` : ''}
        </span>
        <button
          className="rounded-full p-2 hover:bg-white/10"
          onClick={onClose}
          title="Yopish (Esc)"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
        {/* Avval kichik nusxa (darhol), keyin asosiy surat ustiga chiqadi. */}
        <img
          src={cur.url}
          alt=""
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          style={{ backgroundImage: `url(${cur.thumb_url})`, backgroundSize: 'contain' }}
          onClick={(e) => e.stopPropagation()}
        />
        {items.length > 1 && (
          <>
            <button
              className="absolute left-3 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 disabled:opacity-20"
              disabled={i === 0}
              onClick={(e) => {
                e.stopPropagation();
                setI(i - 1);
              }}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              className="absolute right-3 rounded-full bg-white/10 p-3 text-white hover:bg-white/20 disabled:opacity-20"
              disabled={i === items.length - 1}
              onClick={(e) => {
                e.stopPropagation();
                setI(i + 1);
              }}
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Fayl tanlash + drag&drop + Ctrl+V (skrinshot) — bitta joyda. */
function useDropzone(onFiles: (files: File[]) => void, enabled: boolean) {
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!enabled) return;
    // Ctrl+V: zona ekranda bo'lsa (oyna/sahifa ochiq) — skrinshot yoki nusxalangan surat.
    const paste = (e: ClipboardEvent) => {
      if (!ref.current?.isConnected) return;
      const files = imageFiles(e.clipboardData?.items);
      if (files.length) {
        e.preventDefault();
        onFiles(files);
      }
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [enabled, onFiles]);
  const handlers = enabled
    ? {
        onDragOver: (e: DragEvent) => {
          e.preventDefault();
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          const files = imageFiles(e.dataTransfer.files);
          if (files.length) onFiles(files);
        },
      }
    : {};
  return { ref, over, handlers };
}

function AddTile({
  onFiles,
  busy,
  label,
}: {
  onFiles: (f: File[]) => void;
  busy: boolean;
  label: string;
}) {
  return (
    <label
      className={cn(
        'text-muted-foreground hover:border-primary hover:text-primary flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-center text-[11px] transition',
        busy && 'pointer-events-none animate-pulse opacity-60',
      )}
    >
      <ImagePlus className="h-6 w-6" />
      <span className="px-1 leading-tight">{busy ? 'Yuklanmoqda…' : label}</span>
      <input
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = imageFiles(e.target.files);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

async function uploadAll<T>(files: File[], post: (body: unknown) => Promise<T>): Promise<T | null> {
  let last: T | null = null;
  for (const f of files) last = await post(await prepareImage(f));
  return last;
}

/** Mahsulot galereyasi (tahrir oynasida). */
export function ProductPhotos({ productId, name }: { productId: string; name?: string }) {
  const { can, ctx } = useApp();
  const qc = useQueryClient();
  const canAdd = can('products.photo');
  const canManage = can('products.manage');
  const key = ['product-images', productId];
  const list = useQuery({
    queryKey: key,
    queryFn: () => http.get<MediaView[]>(`/products/${productId}/images`),
  });
  const [view, setView] = useState<number | null>(null);
  const done = (images: MediaView[]) => {
    qc.setQueryData(key, images);
    void qc.invalidateQueries({ queryKey: ['products'] });
    void qc.invalidateQueries({ queryKey: ['stock'] });
  };
  const upload = useMutation({
    mutationFn: (files: File[]) =>
      uploadAll(files, (b) =>
        http.post<{ images: MediaView[]; duplicate: boolean }>(`/products/${productId}/images`, b),
      ),
    onSuccess: (r) => {
      if (!r) return;
      done(r.images);
      toast.success(r.duplicate ? 'Bu surat allaqachon bor' : 'Surat saqlandi');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const primary = useMutation({
    mutationFn: (id: string) =>
      http.post<{ images: MediaView[] }>(`/products/${productId}/images/${id}/primary`),
    onSuccess: (r) => done(r.images),
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      http.del<{ images: MediaView[] }>(`/products/${productId}/images/${id}`),
    onSuccess: (r) => {
      done(r.images);
      toast.success('Surat o‘chirildi');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const dz = useDropzone((f) => upload.mutate(f), canAdd && !upload.isPending);
  const images = list.data ?? [];
  return (
    <div
      ref={dz.ref}
      {...dz.handlers}
      className={cn('rounded-lg', dz.over && 'ring-primary ring-2 ring-offset-2')}
    >
      <div className="mb-2 flex items-baseline justify-between">
        <div className="text-sm font-medium">Suratlar</div>
        <div className="text-muted-foreground text-xs">
          {canAdd ? 'Sudrab tashlang yoki Ctrl+V · ' : ''}
          {images.length}/8
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {images.map((m, i) => {
          const mine = m.created_by === ctx.user.id;
          return (
            <div
              key={m.id}
              className="group relative aspect-square overflow-hidden rounded-lg border bg-white"
            >
              <img
                src={m.thumb_url}
                alt=""
                loading="lazy"
                className="h-full w-full cursor-zoom-in object-cover"
                onClick={() => setView(i)}
              />
              {m.is_primary && (
                <span className="absolute left-1 top-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-medium text-white shadow">
                  Asosiy
                </span>
              )}
              {canAdd && (
                <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-gradient-to-t from-black/60 to-transparent p-1 opacity-0 transition group-hover:opacity-100">
                  {!m.is_primary && (
                    <button
                      type="button"
                      title="Asosiy surat qilish"
                      className="rounded bg-white/90 p-1 text-amber-600 hover:bg-white"
                      onClick={() => primary.mutate(m.id)}
                    >
                      <Star className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {(canManage || mine) && (
                    <button
                      type="button"
                      title="O‘chirish"
                      className="rounded bg-white/90 p-1 text-rose-600 hover:bg-white"
                      onClick={() => {
                        if (window.confirm('Surat o‘chirilsinmi?')) remove.mutate(m.id);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {canAdd && images.length < 8 && (
          <AddTile
            onFiles={(f) => upload.mutate(f)}
            busy={upload.isPending}
            label="Surat qo‘shish"
          />
        )}
      </div>
      {!images.length && !list.isLoading && (
        <p className="text-muted-foreground mt-2 text-xs">
          Kirimda tovarni ko‘z bilan tanish uchun 1–3 ta surat qo‘ying: old tomoni, qadoq, yorliq.
        </p>
      )}
      {view !== null && (
        <Lightbox items={images} start={view} onClose={() => setView(null)} title={name} />
      )}
    </div>
  );
}

/** Yangi mahsulot: suratlar saqlashdan OLDIN tanlanadi, mahsulot yaratilgach yuklanadi. */
export function PendingPhotos({
  files,
  onChange,
}: {
  files: File[];
  onChange: (f: File[]) => void;
}) {
  const urls = useRef(new Map<File, string>());
  useEffect(() => {
    const m = urls.current;
    return () => {
      for (const u of m.values()) URL.revokeObjectURL(u);
    };
  }, []);
  const url = (f: File) => {
    let u = urls.current.get(f);
    if (!u) {
      u = URL.createObjectURL(f);
      urls.current.set(f, u);
    }
    return u;
  };
  const add = (more: File[]) => onChange([...files, ...more].slice(0, 8));
  const dz = useDropzone(add, true);
  return (
    <div
      ref={dz.ref}
      {...dz.handlers}
      className={cn('rounded-lg', dz.over && 'ring-primary ring-2 ring-offset-2')}
    >
      <div className="mb-2 text-sm font-medium">Suratlar</div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {files.map((f, i) => (
          <div
            key={i}
            className="group relative aspect-square overflow-hidden rounded-lg border bg-white"
          >
            <img src={url(f)} alt="" className="h-full w-full object-cover" />
            {i === 0 && (
              <span className="absolute left-1 top-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] text-white">
                Asosiy
              </span>
            )}
            <button
              type="button"
              title="Olib tashlash"
              className="absolute right-1 top-1 rounded bg-white/90 p-1 text-rose-600 opacity-0 group-hover:opacity-100"
              onClick={() => onChange(files.filter((_, j) => j !== i))}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {files.length < 8 && <AddTile onFiles={add} busy={false} label="Surat qo‘shish" />}
      </div>
    </div>
  );
}

export async function uploadProductPhotos(productId: string, files: File[]): Promise<number> {
  let ok = 0;
  for (const f of files) {
    await http.post(`/products/${productId}/images`, await prepareImage(f));
    ok++;
  }
  return ok;
}

/** Hujjat ilovalari: nakladnoy, dalolatnoma, shikastlangan tovar surati. */
export function DocAttachments({
  docId,
  attachments,
  canAdd,
}: {
  docId: string;
  attachments: MediaView[];
  canAdd: boolean;
}) {
  const { ctx, can } = useApp();
  const qc = useQueryClient();
  const [view, setView] = useState<number | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['document', docId] });
  const upload = useMutation({
    mutationFn: (files: File[]) =>
      uploadAll(files, (b) =>
        http.post<{ duplicate: boolean }>(`/documents/${docId}/attachments`, b),
      ),
    onSuccess: (r) => {
      refresh();
      if (r) toast.success(r.duplicate ? 'Bu surat allaqachon biriktirilgan' : 'Ilova saqlandi');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => http.del(`/documents/${docId}/attachments/${id}`),
    onSuccess: () => {
      refresh();
      toast.success('Ilova o‘chirildi');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const dz = useDropzone((f) => upload.mutate(f), canAdd && !upload.isPending);
  if (!attachments.length && !canAdd) return null;
  return (
    <div
      ref={dz.ref}
      {...dz.handlers}
      className={cn('rounded-lg', dz.over && 'ring-primary ring-2 ring-offset-2')}
    >
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        <Paperclip className="h-4 w-4" /> Ilovalar (nakladnoy, dalolatnoma, surat)
        <span className="text-muted-foreground text-xs font-normal">{attachments.length}/12</span>
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
        {attachments.map((m, i) => (
          <div
            key={m.id}
            className="group relative aspect-square overflow-hidden rounded-lg border bg-white"
          >
            <img
              src={m.thumb_url}
              alt=""
              loading="lazy"
              className="h-full w-full cursor-zoom-in object-cover"
              onClick={() => setView(i)}
            />
            {(m.created_by === ctx.user.id || ctx.is_owner || can('docs.cancel')) && (
              <button
                type="button"
                title="O‘chirish"
                className="absolute right-1 top-1 rounded bg-white/90 p-1 text-rose-600 opacity-0 group-hover:opacity-100"
                onClick={() => {
                  if (window.confirm('Ilova o‘chirilsinmi?')) remove.mutate(m.id);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        {canAdd && attachments.length < 12 && (
          <AddTile
            onFiles={(f) => upload.mutate(f)}
            busy={upload.isPending}
            label="Nakladnoy surati"
          />
        )}
      </div>
      {view !== null && (
        <Lightbox items={attachments} start={view} onClose={() => setView(null)} title="Ilova" />
      )}
    </div>
  );
}
