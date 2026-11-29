import type { DeviceSettings } from '../api';
import { isTauri, tauriInvoke } from '../device';
import { bytesToBase64, canvasToBits, canvasToEscPos, renderHtmlDocument } from './escpos-raster';
import { labelCssSize, receiptCssWidth } from './templates';

// =============================================================================
// Printer yo'naltirgich (qurilma sozlamasi bo'yicha):
//   • desktop — CLARY Sklad desktop ilovasi: chek/yorliq RASM sifatida
//     (ESC/POS `GS v 0` yoki TSPL `BITMAP`) to'g'ridan printerga, SO'ROVSIZ;
//   • browser — yashirin iframe + window.print() (Chrome'da --kiosk-printing
//     bilan ham so'rovsiz);
//   • none — chop etilmaydi.
// Kirill/lotin/QR — rasm bo'lgani uchun printer kodlash jadvaliga bog'liq emas.
// =============================================================================

export async function listDesktopPrinters(): Promise<string[]> {
  if (!isTauri()) return [];
  try {
    return await tauriInvoke<string[]>('list_printers');
  } catch {
    return [];
  }
}

/** Yashirin iframe'da chop etish (brauzer dialogi yoki kiosk rejimida so'rovsiz). */
export function printHtml(html: string): Promise<void> {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.cssText =
      'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      resolve();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    const done = () => {
      setTimeout(() => iframe.remove(), 1500);
      resolve();
    };
    setTimeout(() => {
      try {
        iframe.contentWindow!.focus();
        iframe.contentWindow!.print();
      } finally {
        done();
      }
    }, 350);
  });
}

const DRAWER = [0x1b, 0x70, 0x00, 0x19, 0xfa]; // ESC p 0 25 250 — pul qutisini ochish

async function sendRaw(printer: string, bytes: Uint8Array, copies = 1): Promise<void> {
  const data = bytesToBase64(bytes);
  for (let i = 0; i < Math.max(1, copies); i++) {
    await tauriInvoke('print_raw', { printerName: printer, dataBase64: data });
  }
}

export async function printReceiptHtml(html: string, s: DeviceSettings['receipt']): Promise<void> {
  if (s.target === 'none') return;
  if (s.target === 'desktop' && isTauri()) {
    const css = receiptCssWidth(s.width_mm);
    const dots = s.dots ?? (s.width_mm === 58 ? 384 : 576);
    const canvas = await renderHtmlDocument(html, css, dots);
    let bytes = canvasToEscPos(canvas, s.width_mm === 58 ? '58mm' : '80mm', { cut: s.cut, dots });
    if (s.open_drawer) bytes = Uint8Array.from([...DRAWER, ...bytes]);
    await sendRaw(s.printer_name, bytes, s.copies);
    return;
  }
  await printHtml(html);
}

/** Pul qutisini ochish (desktop, ESC/POS printerga ulangan quti). */
export async function openDrawer(s: DeviceSettings['receipt']): Promise<boolean> {
  if (!(s.target === 'desktop' && isTauri())) return false;
  await sendRaw(s.printer_name, Uint8Array.from([0x1b, 0x40, ...DRAWER]));
  return true;
}

/** Canvas → TSPL BITMAP (Xprinter/TSC yorliq printerlari). TSPL'da 0 = qora nuqta. */
export function canvasToTspl(
  canvas: HTMLCanvasElement,
  o: { width_mm: number; height_mm: number; gap_mm: number; dpi: 203 | 300 },
): Uint8Array {
  const perMm = o.dpi === 300 ? 12 : 8;
  const wDots = Math.floor((o.width_mm * perMm) / 8) * 8;
  const hDots = Math.round(o.height_mm * perMm);
  const { bits, rowBytes } = canvasToBits(canvas, wDots);
  const rows = Math.min(hDots, Math.floor(bits.length / rowBytes));
  const data = new Uint8Array(rowBytes * hDots).fill(0xff);
  for (let i = 0; i < rows * rowBytes; i++) data[i] = ~bits[i]! & 0xff;
  const head = new TextEncoder().encode(
    `SIZE ${o.width_mm} mm,${o.height_mm} mm\r\nGAP ${o.gap_mm} mm,0 mm\r\nDIRECTION 1\r\nCLS\r\nBITMAP 0,0,${rowBytes},${hDots},0,`,
  );
  const tail = new TextEncoder().encode('\r\nPRINT 1,1\r\n');
  const out = new Uint8Array(head.length + data.length + tail.length);
  out.set(head, 0);
  out.set(data, head.length);
  out.set(tail, head.length + data.length);
  return out;
}

/**
 * Yorliqlar: har biri alohida HTML (bir yorliq) → desktop'da TSPL/ESC-POS rasm;
 * brauzerda — barcha yorliqlar bitta sahifada (@page = yorliq o'lchami).
 */
export async function printLabels(
  oneLabelHtml: (i: number) => string,
  count: number,
  allHtml: string,
  s: DeviceSettings['label'],
): Promise<void> {
  if (s.target === 'none' || count <= 0) return;
  if (s.target === 'desktop' && isTauri()) {
    const { w } = labelCssSize(s.width_mm, s.height_mm);
    const perMm = s.dpi === 300 ? 12 : 8;
    const dots = Math.floor((s.width_mm * perMm) / 8) * 8;
    for (let i = 0; i < count; i++) {
      const canvas = await renderHtmlDocument(oneLabelHtml(i), w, dots, 120);
      const bytes =
        s.protocol === 'tspl'
          ? canvasToTspl(canvas, s)
          : canvasToEscPos(canvas, '58mm', { dots, cut: false, feedLines: 1 });
      await sendRaw(s.printer_name, bytes);
    }
    return;
  }
  await printHtml(allHtml);
}

export async function printA4(html: string, s: DeviceSettings['a4']): Promise<void> {
  if (s.target === 'none') return;
  await printHtml(html);
}
