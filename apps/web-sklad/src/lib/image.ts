// =============================================================================
// Surat tayyorlash (brauzer): kichraytirish + JPEG, EXIF burilishi hisobga olinadi.
// Asosiy ≤1600 px (kattalashtirib ko'rish), kichik ≤400 px (ro'yxatlar, kirim
// qatorlari). Server faqat tekshiradi va saqlaydi — og'ir ish shu yerda.
// =============================================================================

export type MediaRef = { sha: string; thumb_sha: string; url: string; thumb_url: string };
export type MediaView = MediaRef & {
  id: string;
  width: number | null;
  height: number | null;
  bytes: number;
  note: string | null;
  is_primary: boolean;
  created_by: string | null;
  created_at: string;
  /** 'jpg' | 'png' | 'webp' | 'pdf' (yetkazib beruvchi shartnomasi PDF bo'lishi mumkin) */
  ext?: string;
  /** Asl fayl nomi (PDF uchun ro'yxatda ko'rinadi) */
  file_name?: string | null;
};
export type PreparedImage = { data: string; thumb: string };

const MAIN_SIDE = 1600;
const THUMB_SIDE = 400;
const MAX_UPLOAD = 2.8 * 1024 * 1024;

type Drawable = ImageBitmap | HTMLImageElement;

async function decode(file: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* eski brauzer yoki HEIC — <img> bilan urinib ko'ramiz */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function size(d: Drawable) {
  return 'naturalWidth' in d
    ? { w: d.naturalWidth, h: d.naturalHeight }
    : { w: d.width, h: d.height };
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]+,/, ''));
    r.onerror = () => reject(new Error('Faylni o‘qib bo‘lmadi'));
    r.readAsDataURL(blob);
  });
}

async function encode(d: Drawable, maxSide: number, quality: number): Promise<Blob> {
  const { w, h } = size(d);
  const k = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k));
  const ch = Math.max(1, Math.round(h * k));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Brauzer suratni qayta ishlay olmadi');
  g.fillStyle = '#ffffff'; // JPEG'da shaffoflik yo'q — oq fon
  g.fillRect(0, 0, cw, ch);
  g.imageSmoothingQuality = 'high';
  g.drawImage(d, 0, 0, cw, ch);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('Suratni siqib bo‘lmadi');
  return blob;
}

/** Fayl (kamera/galereya/drag&drop/clipboard) → yuklashga tayyor {data, thumb} (base64). */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (file.size > 60 * 1024 * 1024) throw new Error('Fayl juda katta (60 MB dan ortiq)');
  if (file.type && !file.type.startsWith('image/')) throw new Error('Faqat surat fayli');
  let d: Drawable;
  try {
    d = await decode(file);
  } catch {
    throw new Error(
      'Surat ochilmadi — JPEG, PNG yoki WebP tanlang (iPhone HEIC: “Eng mos” formatda)',
    );
  }
  try {
    let q = 0.82;
    let main = await encode(d, MAIN_SIDE, q);
    while (main.size > MAX_UPLOAD && q > 0.45) {
      q -= 0.12;
      main = await encode(d, MAIN_SIDE, q);
    }
    const thumb = await encode(d, THUMB_SIDE, 0.74);
    return { data: await toBase64(main), thumb: await toBase64(thumb) };
  } finally {
    if ('close' in d) d.close();
  }
}

/** Clipboard/drag&drop'dan kelgan elementlardan suratlarni ajratadi. */
export function imageFiles(
  list: FileList | File[] | DataTransferItemList | null | undefined,
): File[] {
  if (!list) return [];
  const out: File[] = [];
  for (const x of Array.from(list as ArrayLike<File | DataTransferItem>)) {
    const f = x instanceof File ? x : x.kind === 'file' ? x.getAsFile() : null;
    if (f && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name))) out.push(f);
  }
  return out;
}
