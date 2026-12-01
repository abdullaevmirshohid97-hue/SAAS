// Excel (.xlsx) render — ExcelJS (faqat yuklab olishda yuklanadi).
// Har varaq: sarlavha bloki (klinika, hisobot nomi, davr, filtrlar, kim/qachon),
// keyin bloklar. Asosiy jadvalda avtofiltr + qotgan sarlavha; "Jami" qatori
// SUBTOTAL formulasi bilan — Excel'da filtrlansa jami ham o'zgaradi.
import type * as ExcelNS from 'exceljs';

import {
  columnsFor,
  fmtCell,
  fmtDateTime,
  sheetTitle,
  totalsFor,
  type CellValue,
  type ColKind,
  type ReportBlock,
  type ReportColumn,
  type ReportDoc,
  type ReportKpi,
  type ReportSheet,
  type ReportTable,
  type Tone,
} from './model';

type Excel = typeof ExcelNS;
type WS = ExcelNS.Worksheet;

async function loadExcel(): Promise<Excel> {
  const mod = (await import('exceljs/dist/exceljs.bare.min.js')) as unknown as Excel & {
    default?: Excel;
  };
  return mod.default?.Workbook ? mod.default : mod;
}

const C = {
  ink: 'FF0F172A',
  sub: 'FF475569',
  faint: 'FF94A3B8',
  brand: 'FF1D4ED8',
  head: 'FF1E3A8A',
  line: 'FFE2E8F0',
  zebra: 'FFF8FAFC',
  soft: 'FFF1F5F9',
  total: 'FFE2E8F0',
  warnBg: 'FFFFF7ED',
  warn: 'FFB45309',
  infoBg: 'FFEFF6FF',
};

const TONE: Record<Tone, string> = {
  success: 'FF047857',
  danger: 'FFBE123C',
  warning: 'FFB45309',
  info: 'FF1D4ED8',
  muted: 'FF94A3B8',
};

const NUM_FMT: Partial<Record<ColKind, string>> = {
  int: '#,##0',
  money: '#,##0',
  pct: '0.0%',
  date: 'dd.mm.yyyy',
  datetime: 'dd.mm.yyyy hh:mm',
};

const isNum = (k?: ColKind) => k === 'int' || k === 'money' || k === 'pct';

/** Excel sanani UTC deb yozadi — mahalliy (ekrandagi) vaqt saqlansin. */
function excelDate(d: Date): Date {
  return new Date(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()),
  );
}

function cellValue(v: CellValue): ExcelNS.CellValue {
  if (v == null || v === '') return null;
  if (v instanceof Date) return excelDate(v);
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return v;
}

const thin = (argb = C.line): Partial<ExcelNS.Border> => ({ style: 'thin', color: { argb } });
const box = (argb = C.line): Partial<ExcelNS.Borders> => ({
  top: thin(argb),
  left: thin(argb),
  bottom: thin(argb),
  right: thin(argb),
});
const fill = (argb: string): ExcelNS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

function defaultWidth(c: ReportColumn): number {
  if (c.width) return c.width;
  switch (c.kind) {
    case 'money':
      return 15;
    case 'int':
      return 10;
    case 'pct':
      return 9;
    case 'date':
      return 12;
    case 'datetime':
      return 17;
    default:
      return 22;
  }
}

/** Matnli katak necha qatorga o'raladi (taxminan) — qator balandligi uchun. */
function lineCount(text: string, width: number): number {
  const per = Math.max(4, Math.floor(width * 1.15));
  return text.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / per)), 0);
}

class SheetWriter {
  row = 1;
  constructor(
    readonly ws: WS,
    readonly widths: number[],
  ) {}

  get ncols() {
    return this.widths.length;
  }

  /** start ustunidan boshlab kamida `min` kenglikkacha birlashtiriladigan oxirgi ustun */
  spanEnd(start: number, min: number): number {
    let w = 0;
    let c = start;
    for (; c <= this.ncols; c++) {
      w += this.widths[c - 1] ?? 10;
      if (w >= min) return c;
    }
    return this.ncols;
  }

  line(
    text: string,
    font: Partial<ExcelNS.Font>,
    opts: { fill?: string; height?: number; wrap?: boolean } = {},
  ) {
    const r = this.ws.getRow(this.row);
    this.ws.mergeCells(this.row, 1, this.row, this.ncols);
    const cell = r.getCell(1);
    cell.value = text;
    cell.font = { name: 'Calibri', ...font };
    cell.alignment = { vertical: 'middle', wrapText: !!opts.wrap };
    if (opts.fill) cell.fill = fill(opts.fill);
    const total = this.widths.reduce((s, w) => s + w, 0);
    const h = opts.height ?? (opts.wrap ? 15 * lineCount(text, total) + 4 : undefined);
    if (h) r.height = h;
    this.row++;
  }

  blank(h?: number) {
    if (h) this.ws.getRow(this.row).height = h;
    this.row++;
  }
}

function writeHeader(w: SheetWriter, doc: ReportDoc) {
  w.line(doc.clinic, { bold: true, size: 15, color: { argb: C.ink } }, { height: 22 });
  w.line(doc.title, { bold: true, size: 12, color: { argb: C.brand } }, { height: 18 });
  w.line(`Davr: ${doc.period}`, { size: 10, color: { argb: C.sub } });
  if (doc.filters.length) {
    w.line(
      `Filtr: ${doc.filters.map((f) => `${f.label} — ${f.value}`).join('  ·  ')}`,
      { size: 10, color: { argb: C.sub } },
      { wrap: true },
    );
  }
  w.line(
    `Tayyorlandi: ${fmtDateTime(doc.generatedAt)}${doc.author ? `  ·  ${doc.author}` : ''}  ·  Clary`,
    { size: 9, italic: true, color: { argb: C.faint } },
  );
  w.blank(6);
}

function writeKpis(w: SheetWriter, items: ReportKpi[]) {
  // Ko'rsatkich nomi — chapdagi ustunlar (≥26 belgi), qiymati — keyingilari (≥18)
  const labelEnd = Math.min(w.spanEnd(1, 26), w.ncols - 1);
  const valueStart = labelEnd + 1;
  const valueEnd = Math.max(valueStart, w.spanEnd(valueStart, 18));
  for (const k of items) {
    const r = w.ws.getRow(w.row);
    if (labelEnd > 1) w.ws.mergeCells(w.row, 1, w.row, labelEnd);
    if (valueEnd > valueStart) w.ws.mergeCells(w.row, valueStart, w.row, valueEnd);
    const l = r.getCell(1);
    l.value = k.hint ? `${k.label} (${k.hint})` : k.label;
    l.font = { name: 'Calibri', size: 10, color: { argb: C.sub } };
    l.fill = fill(C.soft);
    l.border = box();
    l.alignment = { vertical: 'middle', wrapText: true };
    const v = r.getCell(valueStart);
    v.value = cellValue(k.value);
    v.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: k.tone ? TONE[k.tone] : C.ink },
    };
    v.border = box();
    v.alignment = { vertical: 'middle', horizontal: isNum(k.kind) ? 'right' : 'left' };
    const nf = k.kind ? NUM_FMT[k.kind] : undefined;
    if (nf) v.numFmt = nf;
    r.height = 18;
    w.row++;
  }
  w.blank();
}

function writeTable(w: SheetWriter, t: ReportTable, mainOnSheet: boolean) {
  const cols = columnsFor(t, 'xlsx');
  if (t.title) {
    w.line(t.title, { bold: true, size: 11, color: { argb: C.head } }, { height: 18 });
  }
  const ws = w.ws;
  const headRow = w.row;
  const hr = ws.getRow(headRow);
  cols.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = c.header;
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill(C.head);
    cell.border = box(C.head);
    cell.alignment = {
      vertical: 'middle',
      horizontal: isNum(c.kind) ? 'right' : c.kind === 'date' ? 'center' : 'left',
      wrapText: true,
    };
  });
  hr.height = Math.max(20, ...cols.map((c, i) => 14 * lineCount(c.header, w.widths[i] ?? 10)));
  w.row++;

  const firstData = w.row;
  if (t.rows.length === 0) {
    w.line(t.empty ?? "Ma'lumot yo'q", { italic: true, size: 10, color: { argb: C.faint } });
  }
  t.rows.forEach((r, idx) => {
    const row = ws.getRow(w.row);
    let lines = 1;
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const raw = r.v[c.key];
      // Jamiga kirmaydigan summa — matn (SUBTOTAL/SUM uni hisoblamaydi)
      const asText = r.noTotal && c.total === 'sum' && typeof raw === 'number';
      cell.value = asText ? fmtCell(raw, c.kind) : cellValue(raw);
      const nf = c.kind && !asText ? NUM_FMT[c.kind] : undefined;
      if (nf) cell.numFmt = nf;
      const tone = asText ? 'muted' : r.tones?.[c.key];
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: !!r.bold,
        italic: !!r.muted,
        strike: !!r.muted && isNum(c.kind),
        color: { argb: r.muted ? C.faint : tone ? TONE[tone] : C.ink },
      };
      cell.border = box();
      if (r.bold) cell.fill = fill(C.soft);
      else if (idx % 2 === 1) cell.fill = fill(C.zebra);
      cell.alignment = {
        vertical: 'top',
        horizontal: isNum(c.kind) ? 'right' : c.kind === 'date' ? 'center' : 'left',
        wrapText: !isNum(c.kind),
      };
      if (typeof raw === 'string' && raw)
        lines = Math.max(lines, lineCount(raw, w.widths[i] ?? 10));
    });
    if (lines > 1) row.height = Math.min(15 * lines + 2, 300);
    w.row++;
  });
  const lastData = w.row - 1;

  const tot = totalsFor(t, cols);
  if (tot && t.rows.length) {
    const row = ws.getRow(w.row);
    // SUBTOTAL(109) faqat ko'rinadigan qatorlarni qo'shadi (Excel filtri bilan
    // birga ishlaydi). Oraliq jami/bekor qatorlari bo'lsa — tayyor qiymat.
    const plain = t.rows.every((r) => !r.bold && !r.muted);
    const labelCol = Math.max(
      0,
      cols.findIndex((c) => !isNum(c.kind) && c.kind !== 'date' && c.kind !== 'datetime'),
    );
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const v = tot.values[c.key];
      if (i === labelCol && v == null) cell.value = tot.label;
      else if (c.total === 'sum' && plain && typeof v === 'number') {
        const L = ws.getColumn(i + 1).letter;
        cell.value = { formula: `SUBTOTAL(109,${L}${firstData}:${L}${lastData})`, result: v };
      } else cell.value = cellValue(v);
      const nf = c.kind ? NUM_FMT[c.kind] : undefined;
      if (nf) cell.numFmt = nf;
      cell.font = { name: 'Calibri', bold: true, size: 10.5, color: { argb: C.ink } };
      cell.fill = fill(C.total);
      cell.border = { ...box(), top: { style: 'medium', color: { argb: C.head } } };
      cell.alignment = { vertical: 'middle', horizontal: isNum(c.kind) ? 'right' : 'left' };
    });
    row.height = 20;
    w.row++;
  }

  if (mainOnSheet && t.rows.length) {
    ws.autoFilter = {
      from: { row: headRow, column: 1 },
      to: { row: lastData, column: cols.length },
    };
    ws.views = [{ state: 'frozen', ySplit: headRow, showGridLines: false }];
    ws.pageSetup.printTitlesRow = `${headRow}:${headRow}`;
  }
  w.blank();
}

function renderSheet(wb: ExcelNS.Workbook, doc: ReportDoc, sheet: ReportSheet, used: Set<string>) {
  const tables = sheet.blocks
    .filter((b): b is Extract<ReportBlock, { type: 'table' }> => b.type === 'table')
    .map((b) => b.table);
  const ncols = Math.max(2, ...tables.map((t) => columnsFor(t, 'xlsx').length));
  const widths = Array.from({ length: ncols }, () => 8);
  for (const t of tables) {
    columnsFor(t, 'xlsx').forEach((c, i) => {
      widths[i] = Math.max(widths[i] ?? 8, defaultWidth(c));
    });
  }
  if (tables.length === 0) widths.splice(0, widths.length, 34, 26);
  // Sarlavha matnlari sig'ishi uchun varaq juda tor bo'lmasin
  while (widths.reduce((s, x) => s + x, 0) < 60) widths[widths.length - 1]! += 6;

  const ws = wb.addWorksheet(sheetTitle(sheet.name, used), {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: widths.reduce((s, x) => s + x, 0) > 110 ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    },
    headerFooter: {
      oddFooter: `&L${doc.clinic.replace(/&/g, '&&')} · ${doc.title.replace(/&/g, '&&')}&R&P / &N`,
    },
  });
  widths.forEach((wd, i) => {
    ws.getColumn(i + 1).width = wd;
  });

  const w = new SheetWriter(ws, widths);
  writeHeader(w, doc);
  const mainIdx = tables.findIndex((t) => t.main);
  const main = mainIdx >= 0 ? tables[mainIdx] : tables.length === 1 ? tables[0] : undefined;
  for (const b of sheet.blocks) {
    if (b.type === 'heading') {
      w.line(b.sub ? `${b.text}  —  ${b.sub}` : b.text, {
        bold: true,
        size: 12,
        color: { argb: C.ink },
      });
    } else if (b.type === 'note') {
      w.line(
        b.text,
        { italic: true, size: 10, color: { argb: b.tone === 'warning' ? C.warn : C.brand } },
        { wrap: true, fill: b.tone === 'warning' ? C.warnBg : C.infoBg },
      );
      w.blank(6);
    } else if (b.type === 'kpis') {
      writeKpis(w, b.items);
    } else {
      writeTable(w, b.table, b.table === main);
    }
  }
}

export async function renderXlsx(doc: ReportDoc): Promise<Blob> {
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  wb.creator = doc.author ?? 'Clary';
  wb.lastModifiedBy = doc.author ?? 'Clary';
  wb.created = doc.generatedAt;
  wb.modified = doc.generatedAt;
  wb.title = doc.title;
  wb.company = doc.clinic;
  const used = new Set<string>();
  for (const sheet of doc.sheets) renderSheet(wb, doc, sheet, used);
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
