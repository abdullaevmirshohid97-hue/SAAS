// PDF render — jsPDF + jspdf-autotable, Roboto shrifti (lotin/kirill, o'zbekcha
// belgilar). Faqat yuklab olishda yuklanadi. Matn vektor — tiniq, nusxalanadi,
// qidiriladi (rasmga aylantirilgan "skrinshot" PDF emas).
import { jsPDF } from 'jspdf';
import { autoTable, type CellHookData, type RowInput, type Styles } from 'jspdf-autotable';

import boldUrl from './fonts/Roboto-Bold.ttf?url';
import regularUrl from './fonts/Roboto-Regular.ttf?url';
import {
  columnsFor,
  fmtCell,
  fmtDateTime,
  totalsFor,
  type ColKind,
  type ReportBlock,
  type ReportDoc,
  type ReportKpi,
  type ReportTable,
  type Tone,
} from './model';

type RGB = [number, number, number];
const INK: RGB = [15, 23, 42];
const SUB: RGB = [71, 85, 105];
const FAINT: RGB = [148, 163, 184];
const BRAND: RGB = [29, 78, 216];
const HEAD: RGB = [30, 58, 138];
const LINE: RGB = [226, 232, 240];
const SOFT: RGB = [241, 245, 249];
const ZEBRA: RGB = [248, 250, 252];
const TONE: Record<Tone, RGB> = {
  success: [4, 120, 87],
  danger: [190, 18, 60],
  warning: [180, 83, 9],
  info: [29, 78, 216],
  muted: [148, 163, 184],
};

// ---------------------------------------------------------------------------
// Shrift: bir marta yuklanadi; qaysi belgilar borligi (cmap) aniqlanadi —
// shriftda yo'q belgi PDF'da bo'sh kvadrat bo'lib chiqmasin.
// ---------------------------------------------------------------------------
type Fonts = { regular: string; bold: string; covered: Set<number> };
let fontsPromise: Promise<Fonts> | null = null;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** TrueType cmap (format 4 / 12) — shriftdagi Unicode belgilar to'plami */
export function fontCoverage(buf: ArrayBuffer): Set<number> {
  const v = new DataView(buf);
  const out = new Set<number>();
  const numTables = v.getUint16(4);
  let cmap = -1;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(
      v.getUint8(rec),
      v.getUint8(rec + 1),
      v.getUint8(rec + 2),
      v.getUint8(rec + 3),
    );
    if (tag === 'cmap') cmap = v.getUint32(rec + 8);
  }
  if (cmap < 0) return out;
  const n = v.getUint16(cmap + 2);
  for (let i = 0; i < n; i++) {
    const r = cmap + 4 + i * 8;
    const platform = v.getUint16(r);
    const sub = cmap + v.getUint32(r + 4);
    const format = v.getUint16(sub);
    if (format === 4 && platform === 3) {
      const segX2 = v.getUint16(sub + 6);
      const ends = sub + 14;
      const starts = ends + segX2 + 2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = v.getUint16(ends + s * 2);
        for (let c = v.getUint16(starts + s * 2); c <= end && c !== 0xffff; c++) out.add(c);
      }
    } else if (format === 12) {
      const groups = v.getUint32(sub + 12);
      for (let g = 0; g < groups; g++) {
        const gr = sub + 16 + g * 12;
        const end = v.getUint32(gr + 4);
        for (let c = v.getUint32(gr); c <= end; c++) out.add(c);
      }
    }
  }
  return out;
}

async function loadFonts(): Promise<Fonts> {
  fontsPromise ??= (async () => {
    const get = async (url: string) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Shrift yuklanmadi (${res.status})`);
      return res.arrayBuffer();
    };
    const [r, b] = await Promise.all([get(regularUrl), get(boldUrl)]);
    return { regular: toBase64(r), bold: toBase64(b), covered: fontCoverage(r) };
  })();
  try {
    return await fontsPromise;
  } catch (e) {
    fontsPromise = null;
    throw e;
  }
}

/** Shriftda yo'q belgilarning o'xshash o'rnini bosuvchilari */
const SUBST = new Map<number, string>([
  [0x02bb, '‘'], // ʻ (o'zbekcha oʻ/gʻ) → ‘
  [0x02bc, '’'], // ʼ → ’
  [0x2192, '->'],
  [0x2190, '<-'],
  [0x202f, ' '], // tor bo'sh joy
  [0x2007, ' '],
  [0x2713, '+'],
]);

function makeSanitizer(covered: Set<number>) {
  return (s: string): string => {
    let out = '';
    for (const ch of s.normalize('NFC')) {
      const cp = ch.codePointAt(0)!;
      if (ch === '\n' || covered.has(cp)) out += ch;
      else if (SUBST.has(cp)) out += SUBST.get(cp);
      else if (/\s/.test(ch)) out += ' ';
      // qolganlari (emoji va h.k.) tashlanadi
    }
    return out.replace(/ {2,}/g, ' ').replace(/^ +| +$/gm, '');
  };
}

const isNum = (k?: ColKind) => k === 'int' || k === 'money' || k === 'pct';

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
export async function renderPdf(doc: ReportDoc): Promise<Blob> {
  const fonts = await loadFonts();
  const T = makeSanitizer(fonts.covered);
  const blocks = doc.pdf?.blocks ?? doc.sheets.flatMap((s) => s.blocks);
  const landscape = doc.pdf?.landscape ?? false;

  const pdf = new jsPDF({
    orientation: landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  pdf.addFileToVFS('Roboto-Regular.ttf', fonts.regular);
  pdf.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
  pdf.addFileToVFS('Roboto-Bold.ttf', fonts.bold);
  pdf.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
  pdf.setFont('Roboto', 'normal');
  pdf.setProperties({
    title: T(`${doc.title} — ${doc.clinic}`),
    subject: T(doc.period),
    author: T(doc.author ?? doc.clinic),
    creator: 'Clary',
  });

  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = landscape ? 10 : 12;
  const TOP = 15; // 2-sahifadan boshlab (yuqorida qisqa sarlavha bor)
  const BOTTOM = 14; // pastda sahifa raqami
  const CW = W - 2 * M;
  let y = 0;

  const font = (size: number, bold = false, color: RGB = INK) => {
    pdf.setFont('Roboto', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(...color);
  };
  const ensure = (need: number) => {
    if (y + need > H - BOTTOM) {
      pdf.addPage();
      y = TOP;
    }
  };

  // --- Sarlavha (1-sahifa) --------------------------------------------------
  pdf.setFillColor(...BRAND);
  pdf.rect(0, 0, W, 2.2, 'F');
  y = 11;
  font(8, false, FAINT);
  pdf.text(T(`Tayyorlandi: ${fmtDateTime(doc.generatedAt)}`), W - M, y, { align: 'right' });
  if (doc.author) pdf.text(T(doc.author), W - M, y + 4, { align: 'right' });
  const headW = CW - 62;
  font(15, true, INK);
  for (const ln of pdf.splitTextToSize(T(doc.clinic), headW) as string[]) {
    pdf.text(ln, M, y + 1);
    y += 6.2;
  }
  font(12, true, BRAND);
  pdf.text(T(doc.title), M, y + 1.5);
  y += 7;
  font(9.5, false, SUB);
  pdf.text(T(`Davr: ${doc.period}`), M, y);
  y += 4.6;
  if (doc.filters.length) {
    const ftxt = `Filtr: ${doc.filters.map((f) => `${f.label} — ${f.value}`).join('   ·   ')}`;
    font(8.8, false, SUB);
    for (const ln of pdf.splitTextToSize(T(ftxt), CW) as string[]) {
      pdf.text(ln, M, y);
      y += 4.2;
    }
  }
  y += 1.5;
  pdf.setDrawColor(...LINE);
  pdf.setLineWidth(0.3);
  pdf.line(M, y, W - M, y);
  y += 5;

  // --- Bloklar ----------------------------------------------------------------
  const kpis = (items: ReportKpi[]) => {
    // Qatorlar teng bo'lsin (5 ta → 3+2, 4+1 emas)
    const max = landscape ? 6 : 4;
    const rows = Math.ceil(items.length / max);
    const perRow = Math.max(1, Math.ceil(items.length / rows));
    const gap = 3;
    const cw = (CW - gap * (perRow - 1)) / perRow;
    const ch = 17;
    for (let i = 0; i < items.length; i += perRow) {
      ensure(ch + 3);
      items.slice(i, i + perRow).forEach((k, j) => {
        const x = M + j * (cw + gap);
        pdf.setFillColor(...ZEBRA);
        pdf.setDrawColor(...LINE);
        pdf.setLineWidth(0.25);
        pdf.roundedRect(x, y, cw, ch, 1.6, 1.6, 'FD');
        font(7.4, false, SUB);
        pdf.text((pdf.splitTextToSize(T(k.label), cw - 5) as string[])[0] ?? '', x + 2.6, y + 4.8);
        const val = fmtCell(k.value, k.kind ?? 'text') || '—';
        const suffix = k.kind === 'money' ? " so'm" : '';
        font(val.length > 14 ? 10.5 : 12.5, true, k.tone ? TONE[k.tone] : INK);
        pdf.text(T(val + suffix), x + 2.6, y + 11.2, { maxWidth: cw - 5 });
        if (k.hint) {
          font(6.8, false, FAINT);
          pdf.text((pdf.splitTextToSize(T(k.hint), cw - 5) as string[])[0] ?? '', x + 2.6, y + 15);
        }
      });
      y += ch + gap;
    }
    y += 2;
  };

  const heading = (text: string, sub?: string) => {
    ensure(26); // sarlavha sahifa oxirida yolg'iz qolmasin
    if (y > TOP + 1) y += 1.5;
    pdf.setFillColor(...BRAND);
    pdf.rect(M, y, 1.1, 5, 'F');
    font(11, true, INK);
    pdf.text(T(text), M + 3, y + 3.9);
    if (sub) {
      const tw = pdf.getTextWidth(T(text));
      font(8.5, false, SUB);
      pdf.text(T(sub), M + 3 + tw + 3, y + 3.9);
    }
    y += 8;
  };

  const note = (text: string, tone: 'warning' | 'info' = 'info') => {
    font(8.5, false, tone === 'warning' ? TONE.warning : BRAND);
    const lines = pdf.splitTextToSize(T(text), CW - 6) as string[];
    const h = lines.length * 3.9 + 4;
    ensure(h + 2);
    pdf.setFillColor(...(tone === 'warning' ? ([255, 247, 237] as RGB) : ([239, 246, 255] as RGB)));
    pdf.roundedRect(M, y, CW, h, 1.4, 1.4, 'F');
    lines.forEach((ln, i) => pdf.text(ln, M + 3, y + 4.6 + i * 3.9));
    y += h + 4;
  };

  const table = (t: ReportTable) => {
    const cols = columnsFor(t, 'pdf');
    if (t.title) heading(t.title);
    else ensure(16);
    const weights = cols.map((c) =>
      c.width ? c.width : c.kind === 'money' ? 15 : c.kind === 'int' ? 9 : 18,
    );
    const sumW = weights.reduce((s, x) => s + x, 0);
    const tableW = CW * Math.min(1, Math.max(0.3, t.pdfWidth ?? 1));
    const columnStyles: Record<number, Partial<Styles>> = {};
    cols.forEach((c, i) => {
      columnStyles[i] = {
        cellWidth: (tableW * weights[i]!) / sumW,
        halign: isNum(c.kind) ? 'right' : c.kind === 'date' ? 'center' : 'left',
      };
    });
    const body: RowInput[] = t.rows.map((r) =>
      cols.map((c) => {
        const tone = r.muted || (r.noTotal && c.total === 'sum') ? 'muted' : r.tones?.[c.key];
        const styles: Partial<Styles> = {};
        if (tone) styles.textColor = TONE[tone];
        if (r.bold) {
          styles.fontStyle = 'bold';
          styles.fillColor = SOFT;
        }
        return { content: T(fmtCell(r.v[c.key], c.kind)), styles };
      }),
    );
    if (body.length === 0) {
      body.push([
        {
          content: T(t.empty ?? "Ma'lumot yo'q"),
          colSpan: cols.length,
          styles: { textColor: FAINT, halign: 'center' },
        },
      ]);
    }
    const tot = t.rows.length ? totalsFor(t, cols) : null;
    let foot: RowInput[] | undefined;
    if (tot) {
      const labelCol = Math.max(
        0,
        cols.findIndex((c) => !isNum(c.kind) && c.kind !== 'date' && c.kind !== 'datetime'),
      );
      foot = [
        cols.map((c, i) => {
          const v = tot.values[c.key];
          const content = i === labelCol && v == null ? tot.label : fmtCell(v, c.kind);
          return { content: T(content), styles: { halign: isNum(c.kind) ? 'right' : 'left' } };
        }),
      ];
    }
    const muted = new Set(t.rows.flatMap((r, i) => (r.muted ? [i] : [])));
    autoTable(pdf, {
      startY: y,
      margin: { left: M, right: M, top: TOP, bottom: BOTTOM },
      tableWidth: tableW,
      head: [
        cols.map((c) => ({
          content: T(c.header),
          styles: {
            halign: isNum(c.kind) ? 'right' : c.kind === 'date' ? 'center' : 'left',
          } as Partial<Styles>,
        })),
      ],
      body,
      foot,
      theme: 'grid',
      showHead: 'everyPage',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
      styles: {
        font: 'Roboto',
        fontSize: landscape ? 7.5 : 8,
        textColor: INK,
        lineColor: LINE,
        lineWidth: 0.15,
        cellPadding: { top: 1.25, bottom: 1.25, left: 1.5, right: 1.5 },
        overflow: 'linebreak',
        valign: 'top',
      },
      headStyles: {
        fillColor: HEAD,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        valign: 'middle',
        lineColor: HEAD,
      },
      footStyles: { fillColor: [226, 232, 240], textColor: INK, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: ZEBRA },
      columnStyles,
      // Bekor qilingan qatorlar summasi ustidan chiziq
      didDrawCell: (d: CellHookData) => {
        if (d.section !== 'body' || !muted.has(d.row.index)) return;
        if (cols[d.column.index]?.kind !== 'money' || !d.cell.text.join('')) return;
        const tw = pdf.getTextWidth(d.cell.text.join(''));
        const x2 = d.cell.x + d.cell.width - d.cell.padding('right');
        const yMid = d.cell.y + d.cell.padding('top') + 1.4;
        pdf.setDrawColor(...FAINT);
        pdf.setLineWidth(0.2);
        pdf.line(x2 - tw, yMid, x2, yMid);
      },
    });
    const last = (pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    y = (last?.finalY ?? y) + 6;
  };

  for (const b of blocks as ReportBlock[]) {
    if (b.type === 'kpis') kpis(b.items);
    else if (b.type === 'heading') heading(b.text, b.sub);
    else if (b.type === 'note') note(b.text, b.tone);
    else table(b.table);
  }

  // --- Har sahifada: yuqorida qisqa sarlavha (2-sahifadan), pastda raqam -------
  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    if (i > 1) {
      font(7.5, false, FAINT);
      pdf.text(T(`${doc.clinic}  ·  ${doc.title}  ·  ${doc.period}`), M, 8.5, {
        maxWidth: CW,
      });
      pdf.setDrawColor(...LINE);
      pdf.setLineWidth(0.2);
      pdf.line(M, 10.5, W - M, 10.5);
    }
    font(7.5, false, FAINT);
    pdf.text(T(`Clary  ·  ${fmtDateTime(doc.generatedAt)}`), M, H - 6);
    pdf.text(`${i} / ${pages}`, W - M, H - 6, { align: 'right' });
  }

  return pdf.output('blob');
}
