import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import JsBarcode from 'jsbarcode';

import type { Row } from '../api';
import { dateOnly, DOC_TYPE, dt, fmt, MOVE, qty, unit } from '../format';

// =============================================================================
// Chop etish shablonlari: chek (58/80 mm), yorliq (label), A4 nakladnoy,
// akt sverka, smena (Z) hisoboti. Hammasi to'liq HTML hujjat — brauzerda ham,
// desktop'da rasm (ESC/POS/TSPL) sifatida ham bir xil ko'rinadi.
// =============================================================================

export const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function qrSvg(value: string, size = 96): string {
  return renderToStaticMarkup(createElement(QRCodeSVG, { value, size, level: 'M', marginSize: 0 }));
}

export function barcodeSvg(
  value: string,
  opts: { height?: number; width?: number; format?: string; fontSize?: number } = {},
): string {
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, value, {
      format: opts.format ?? 'CODE128',
      height: opts.height ?? 40,
      width: opts.width ?? 1.6,
      fontSize: opts.fontSize ?? 12,
      margin: 0,
      displayValue: true,
    });
    return new XMLSerializer().serializeToString(svg);
  } catch {
    return `<div style="font-family:monospace">${esc(value)}</div>`;
  }
}

export type Company = {
  company_name?: string;
  legal_name?: string;
  inn?: string;
  address?: string;
  phone?: string;
  receipt_header?: string;
  receipt_footer?: string;
  receipt_show_qr?: boolean;
  vat_rate?: number;
  vat_included?: boolean;
};

/** Chek kengligi: qog'oz 80mm → bosiladigan ~72mm, 58mm → ~48mm. */
export function receiptCssWidth(widthMm: 58 | 80): number {
  return Math.round((widthMm === 58 ? 48 : 72) * 3.78);
}

function receiptShell(body: string, widthMm: 58 | 80, scale = 1): string {
  const w = receiptCssWidth(widthMm);
  const base = (widthMm === 58 ? 11 : 12.5) * scale;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${widthMm}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    body { width: ${w}px; padding: 4px 2px 10px; font: ${base}px/1.32 Arial, 'Segoe UI', sans-serif; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: 700; }
    .big { font-size: ${base * 1.35}px; } .sm { font-size: ${base * 0.85}px; }
    .hr { border-top: 1px dashed #000; margin: 5px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
    .row > span:last-child { white-space: nowrap; }
    .item { margin: 3px 0; } .item .n { font-weight: 600; word-break: break-word; }
    .qr { display: flex; justify-content: center; margin-top: 6px; }
  </style></head><body>${body}</body></html>`;
}

function companyHead(c: Company): string {
  return [
    c.company_name ? `<div class="c b big">${esc(c.company_name)}</div>` : '',
    c.legal_name ? `<div class="c sm">${esc(c.legal_name)}</div>` : '',
    c.address ? `<div class="c sm">${esc(c.address)}</div>` : '',
    c.phone ? `<div class="c sm">Tel: ${esc(c.phone)}</div>` : '',
    c.inn ? `<div class="c sm">STIR: ${esc(c.inn)}</div>` : '',
    c.receipt_header ? `<div class="c sm">${esc(c.receipt_header)}</div>` : '',
  ].join('');
}

/** Sotuv/vozvrat cheki. `r` — /pos/receipt yoki checkout javobi. */
export function receiptHtml(
  r: Row,
  c: Company,
  opts: { width_mm: 58 | 80; font_scale?: number; copy?: boolean },
): string {
  const isReturn = r.doc_type === 'return_in';
  const lines = (r.lines ?? []) as Row[];
  const pays = (r.payments ?? []) as Row[];
  const total = Number(r.total ?? 0);
  const paid = pays.reduce(
    (s, p) => s + Number(p.amount ?? 0) * (p.direction === 'out' ? 1 : 1),
    0,
  );
  const change = Number(r.meta?.change ?? 0);
  const debt = !isReturn ? Math.max(0, Math.round((total - paid) * 100) / 100) : 0;
  const vat = c.vat_included && c.vat_rate ? (total * c.vat_rate) / (100 + c.vat_rate) : 0;
  const body = `
    ${companyHead(c)}
    <div class="hr"></div>
    <div class="c b">${isReturn ? 'VOZVRAT CHEKI' : 'SOTUV CHEKI'}${opts.copy ? ' (nusxa)' : ''}</div>
    <div class="row sm"><span>№ ${esc(r.number)}</span><span>${esc(dt(r.posted_at ?? r.created_at))}</span></div>
    ${r.cashier_name ? `<div class="sm">Kassir: ${esc(r.cashier_name)}</div>` : ''}
    ${r.shift_number ? `<div class="sm">Smena: ${esc(r.shift_number)}</div>` : ''}
    ${r.customer_code !== 'WALKIN' && r.customer_name ? `<div class="sm">Xaridor: ${esc(r.customer_name)}</div>` : ''}
    ${isReturn && r.source_number ? `<div class="sm">Asl chek: ${esc(r.source_number)}</div>` : ''}
    <div class="hr"></div>
    ${lines
      .map((l) => {
        const factor = Number(l.unit_factor ?? 1);
        const shown =
          factor > 1 && l.unit_label
            ? `${qty(Number(l.quantity) / factor)} ${esc(l.unit_label)}`
            : `${qty(l.quantity)} ${esc(unit(l.base_unit))}`;
        const unitPrice = factor > 1 ? Number(l.price) * factor : Number(l.price);
        return `<div class="item"><div class="n">${esc(l.product_name)}</div>
          <div class="row"><span>${shown} × ${fmt(unitPrice)}</span><span>${fmt(Number(l.quantity) * Number(l.price))}</span></div>
          ${Number(l.discount) > 0 ? `<div class="row sm"><span>Chegirma</span><span>−${fmt(l.discount)}</span></div>` : ''}
          ${l.mxik_code ? `<div class="sm">MXIK: ${esc(l.mxik_code)}</div>` : ''}</div>`;
      })
      .join('')}
    <div class="hr"></div>
    ${Number(r.discount_total) > 0 ? `<div class="row"><span>Chegirma</span><span>−${fmt(r.discount_total)}</span></div>` : ''}
    <div class="row b big"><span>${isReturn ? 'QAYTARILDI' : 'JAMI'}</span><span>${fmt(total)}</span></div>
    ${pays.map((p) => `<div class="row"><span>${esc(p.account_name)}</span><span>${fmt(p.amount)}</span></div>`).join('')}
    ${change > 0 ? `<div class="row"><span>Qaytim</span><span>${fmt(change)}</span></div>` : ''}
    ${debt > 0 ? `<div class="row b"><span>Qarzga</span><span>${fmt(debt)}</span></div>` : ''}
    ${r.customer_balance != null && Number(r.customer_balance) !== 0 ? `<div class="row sm"><span>Umumiy qarz</span><span>${fmt(r.customer_balance)}</span></div>` : ''}
    ${vat > 0 ? `<div class="row sm"><span>Shu jumladan QQS ${c.vat_rate}%</span><span>${fmt(Math.round(vat))}</span></div>` : ''}
    <div class="hr"></div>
    ${c.receipt_show_qr !== false ? `<div class="qr">${qrSvg(`SKLAD:${r.number}`, opts.width_mm === 58 ? 84 : 104)}</div>` : ''}
    ${c.receipt_footer ? `<div class="c sm" style="margin-top:6px">${esc(c.receipt_footer)}</div>` : ''}
    <div class="c sm" style="margin-top:4px">CLARY Sklad</div>`;
  return receiptShell(body, opts.width_mm, opts.font_scale);
}

export function shiftReportHtml(s: Row, c: Company, widthMm: 58 | 80): string {
  const t = (s.totals ?? {}) as Row;
  const accs = (t.accounts ?? []) as Row[];
  const body = `
    ${companyHead(c)}
    <div class="hr"></div>
    <div class="c b">${s.status === 'closed' ? 'Z-HISOBOT (smena yopildi)' : 'X-HISOBOT (oraliq)'}</div>
    <div class="row sm"><span>Smena</span><span>${esc(s.number)}</span></div>
    <div class="row sm"><span>Kassir</span><span>${esc(s.user_name ?? '')}</span></div>
    <div class="row sm"><span>Ochildi</span><span>${esc(dt(s.opened_at))}</span></div>
    ${s.closed_at ? `<div class="row sm"><span>Yopildi</span><span>${esc(dt(s.closed_at))}</span></div>` : ''}
    <div class="hr"></div>
    <div class="row"><span>Sotuvlar (${t.sales_count ?? 0})</span><span>${fmt(t.sales_total)}</span></div>
    ${Number(t.cancelled_count) ? `<div class="row"><span>Bekor qilingan (${t.cancelled_count})</span><span>−${fmt(t.cancelled_total)}</span></div>` : ''}
    <div class="row"><span>Vozvrat (${t.returns_count ?? 0})</span><span>−${fmt(t.returns_total)}</span></div>
    <div class="row"><span>Chegirmalar</span><span>${fmt(t.discount_total)}</span></div>
    <div class="hr"></div>
    ${accs.map((a) => `<div class="row"><span>${esc(a.name)}</span><span>${fmt(a.net)}</span></div>`).join('')}
    <div class="hr"></div>
    <div class="row"><span>Boshlang‘ich naqd</span><span>${fmt(s.opening_cash)}</span></div>
    <div class="row b"><span>Kutilgan naqd</span><span>${fmt(s.expected_cash)}</span></div>
    ${
      s.closing_cash != null
        ? `<div class="row b"><span>Sanalgan naqd</span><span>${fmt(s.closing_cash)}</span></div>
      <div class="row"><span>Farq</span><span>${fmt(Number(s.closing_cash) - Number(s.expected_cash))}</span></div>`
        : ''
    }
    <div class="c sm" style="margin-top:8px">${esc(dt(new Date().toISOString()))}</div>`;
  return receiptShell(body, widthMm);
}

// --- Yorliq (label) -------------------------------------------------------------------
export function labelCssSize(wMm: number, hMm: number) {
  return { w: Math.round(wMm * 3.78), h: Math.round(hMm * 3.78) };
}

export function labelHtml(
  items: Array<{ name: string; sku: string; barcode: string | null; price?: number | null }>,
  o: {
    width_mm: number;
    height_mm: number;
    barcode: 'code128' | 'ean13' | 'qr';
    show_price: boolean;
  },
  single = false,
): string {
  const { w, h } = labelCssSize(o.width_mm, o.height_mm);
  const small = o.height_mm < 30;
  const one = (it: (typeof items)[number]) => {
    const code = it.barcode || it.sku;
    const isEan = o.barcode === 'ean13' && /^\d{13}$/.test(code);
    const graphic =
      o.barcode === 'qr'
        ? qrSvg(code, Math.round(h * 0.55))
        : barcodeSvg(code, {
            format: isEan ? 'EAN13' : 'CODE128',
            height: Math.round(h * (small ? 0.32 : 0.36)),
            width: o.width_mm < 45 ? 1.1 : 1.5,
            fontSize: small ? 9 : 11,
          });
    return `<div class="lb">
      <div class="nm">${esc(it.name)}</div>
      ${o.show_price && it.price != null ? `<div class="pr">${fmt(it.price)} so‘m</div>` : ''}
      <div class="bc">${graphic}</div>
    </div>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${o.width_mm}mm ${o.height_mm}mm; margin: 0; }
    * { box-sizing: border-box; } html, body { margin: 0; padding: 0; background: #fff; color: #000; }
    .lb { width: ${w}px; height: ${h}px; padding: 4px 5px; overflow: hidden; display: flex; flex-direction: column;
          justify-content: space-between; align-items: center; font-family: Arial, sans-serif;
          ${single ? '' : 'page-break-after: always; break-after: page;'} }
    .nm { font-size: ${small ? 9 : 11}px; font-weight: 700; line-height: 1.15; text-align: center; max-height: 2.4em; overflow: hidden; }
    .pr { font-size: ${small ? 12 : 16}px; font-weight: 800; }
    .bc svg { max-width: ${w - 8}px; height: auto; display: block; }
  </style></head><body>${items.map(one).join('')}</body></html>`;
}

// --- A4 hujjatlar -----------------------------------------------------------------------
function a4Shell(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    @page { size: A4; margin: 12mm; }
    body { font: 11.5px/1.4 Arial, sans-serif; color: #111; }
    h1 { font-size: 17px; margin: 0 0 4px; } .muted { color: #555; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th, td { border: 1px solid #999; padding: 4px 6px; vertical-align: top; }
    th { background: #f1f1f1; text-align: left; } td.n, th.n { text-align: right; white-space: nowrap; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin-top: 8px; }
    .tot { margin-top: 8px; text-align: right; font-size: 13px; } .tot b { font-size: 15px; }
    .sign { display: flex; justify-content: space-between; margin-top: 36px; gap: 24px; }
    .sign div { flex: 1; border-top: 1px solid #333; padding-top: 4px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #222; padding-bottom: 6px; }
  </style></head><body>${body}</body></html>`;
}

function a4Company(c: Company): string {
  return `<div><div style="font-weight:700;font-size:14px">${esc(c.company_name || 'Kompaniya')}</div>
    <div class="muted">${[c.legal_name, c.inn ? `STIR ${c.inn}` : '', c.address, c.phone].filter(Boolean).map(esc).join(' · ')}</div></div>`;
}

export function documentA4Html(d: Row, c: Company): string {
  const t = DOC_TYPE[d.doc_type]?.label ?? d.doc_type;
  const lines = (d.lines ?? []) as Row[];
  const count = d.doc_type === 'count';
  const money = !count && d.doc_type !== 'transfer';
  const cur = d.currency && d.currency !== 'UZS' ? ` (${d.currency}, kurs ${fmt(d.rate)})` : '';
  const rows = lines
    .map((l, i) => {
      const lot =
        l.lot_lot_no || l.lot_no
          ? `<div class="muted">Partiya: ${esc(l.lot_lot_no ?? l.lot_no)}${l.lot_expiry || l.expiry_date ? `, muddat ${esc(dateOnly(l.lot_expiry ?? l.expiry_date))}` : ''}</div>`
          : '';
      if (count) {
        const sys = Number(l.system_qty ?? 0);
        return `<tr><td>${i + 1}</td><td>${esc(l.product_name)}${lot}</td><td>${esc(l.sku)}</td><td>${esc(unit(l.base_unit))}</td>
          <td class="n">${l.system_qty == null ? '—' : qty(sys)}</td><td class="n">${qty(l.quantity)}</td>
          <td class="n">${l.system_qty == null ? '—' : qty(Number(l.quantity) - sys)}</td></tr>`;
      }
      return `<tr><td>${i + 1}</td><td>${esc(l.product_name)}${lot}${l.mxik_code ? `<div class="muted">MXIK ${esc(l.mxik_code)}</div>` : ''}</td>
        <td>${esc(l.sku)}</td><td>${esc(l.unit_label || unit(l.base_unit))}</td><td class="n">${qty(Number(l.quantity) / Number(l.unit_factor || 1))}</td>
        ${money ? `<td class="n">${fmt(Number(l.price) * Number(l.unit_factor || 1))}</td><td class="n">${Number(l.discount) ? fmt(l.discount) : ''}</td><td class="n">${fmt(l.amount)}</td>` : ''}</tr>`;
    })
    .join('');
  const head = count
    ? '<th>№</th><th>Mahsulot</th><th>SKU</th><th>Birlik</th><th class="n">Hisobda</th><th class="n">Sanaldi</th><th class="n">Farq</th>'
    : `<th>№</th><th>Mahsulot</th><th>SKU</th><th>Birlik</th><th class="n">Miqdor</th>${money ? '<th class="n">Narx</th><th class="n">Chegirma</th><th class="n">Summa</th>' : ''}`;
  const parties = [
    `<div><span class="muted">Ombor:</span> ${esc(d.warehouse_name)}</div>`,
    d.to_warehouse_name
      ? `<div><span class="muted">Qabul qiluvchi ombor:</span> ${esc(d.to_warehouse_name)}</div>`
      : '',
    d.supplier_name
      ? `<div><span class="muted">Yetkazib beruvchi:</span> ${esc(d.supplier_name)}</div>`
      : '',
    d.customer_name && d.customer_code !== 'WALKIN'
      ? `<div><span class="muted">Xaridor:</span> ${esc(d.customer_name)}</div>`
      : '',
    d.external_ref ? `<div><span class="muted">Faktura №:</span> ${esc(d.external_ref)}</div>` : '',
    d.reason ? `<div><span class="muted">Sabab:</span> ${esc(d.reason)}</div>` : '',
    d.source_number ? `<div><span class="muted">Asos:</span> ${esc(d.source_number)}</div>` : '',
  ].join('');
  const body = `
    <div class="head">${a4Company(c)}<div style="text-align:right"><h1>${esc(t)}</h1>
      <div>№ <b>${esc(d.number)}</b> · ${esc(dateOnly(d.doc_date))}</div>
      <div class="muted">${esc(({ draft: 'Qoralama', reserved: 'Band qilingan', in_transit: 'Yo‘lda', posted: 'O‘tkazilgan', cancelled: 'BEKOR QILINGAN' } as Row)[d.status] ?? d.status)}</div></div></div>
    <div class="grid">${parties}</div>
    <table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
    ${money ? `<div class="tot">${Number(d.discount_total) ? `Chegirma: ${fmt(d.discount_total)}<br>` : ''}${Number(d.extra_cost) ? `Qo‘shimcha xarajat: ${fmt(d.extra_cost)}<br>` : ''}Jami${cur}: <b>${fmt(d.total)}</b>${d.currency !== 'UZS' ? `<br>So‘mda: ${fmt(d.total_base)}` : ''}</div>` : ''}
    ${d.note ? `<p class="muted">Izoh: ${esc(d.note)}</p>` : ''}
    <div class="sign"><div>Topshirdi</div><div>Qabul qildi</div><div>Mas’ul</div></div>
    <p class="muted" style="margin-top:18px">CLARY Sklad · ${esc(dt(new Date().toISOString()))}</p>`;
  return a4Shell(`${t} ${d.number}`, body);
}

export function statementA4Html(s: Row, c: Company): string {
  const p = s.party as Row;
  const rows = ((s.entries ?? []) as Row[])
    .map((e) => {
      const a = Number(e.amount);
      const label = e.document_number ?? e.payment_number ?? e.note ?? '';
      return `<tr><td>${esc(dateOnly(e.occurred_on))}</td><td>${esc(label)}${e.account_name ? ` <span class="muted">(${esc(e.account_name)})</span>` : ''}</td>
        <td class="n">${a > 0 ? fmt(a) : ''}</td><td class="n">${a < 0 ? fmt(-a) : ''}</td><td class="n">${fmt(e.balance)}</td></tr>`;
    })
    .join('');
  const who = s.type === 'customer' ? 'Xaridor' : 'Yetkazib beruvchi';
  const body = `
    <div class="head">${a4Company(c)}<div style="text-align:right"><h1>Solishtirma dalolatnoma (akt sverka)</h1>
      <div>${esc(dateOnly(s.from))} — ${esc(dateOnly(s.to))}</div></div></div>
    <div class="grid"><div><span class="muted">${who}:</span> <b>${esc(p.name)}</b></div>
      <div>${p.tax_id ? `STIR ${esc(p.tax_id)}` : ''} ${p.phone ? `· ${esc(p.phone)}` : ''}</div></div>
    <table><thead><tr><th>Sana</th><th>Hujjat</th><th class="n">${s.type === 'customer' ? 'Debet (qarz +)' : 'Kredit (qarzimiz +)'}</th>
      <th class="n">To‘lov / kamayish</th><th class="n">Qoldiq</th></tr></thead>
      <tbody><tr><td colspan="4"><b>Davr boshiga qoldiq</b></td><td class="n"><b>${fmt(s.opening)}</b></td></tr>${rows}
      <tr><td colspan="2"><b>Aylanma</b></td><td class="n"><b>${fmt(s.debit)}</b></td><td class="n"><b>${fmt(s.credit)}</b></td><td></td></tr>
      <tr><td colspan="4"><b>Davr oxiriga qoldiq</b></td><td class="n"><b>${fmt(s.closing)}</b></td></tr></tbody></table>
    <p>${Number(s.closing) > 0 ? (s.type === 'customer' ? `${esc(p.name)} ning ${esc(c.company_name || 'kompaniya')} oldidagi qarzi` : `${esc(c.company_name || 'Kompaniya')} ning ${esc(p.name)} oldidagi qarzi`) : Number(s.closing) < 0 ? 'Oldindan to‘langan (ortiqcha) summa' : 'Qarz yo‘q'}: <b>${fmt(Math.abs(Number(s.closing)))} so‘m</b></p>
    <div class="sign"><div>${esc(c.company_name || 'Kompaniya')}</div><div>${esc(p.name)}</div></div>`;
  return a4Shell(`Akt sverka ${p.name}`, body);
}

export function tableA4Html(
  title: string,
  cols: string[],
  rows: Array<Array<string | number>>,
  c: Company,
  note?: string,
): string {
  const body = `
    <div class="head">${a4Company(c)}<div style="text-align:right"><h1>${esc(title)}</h1><div class="muted">${esc(dt(new Date().toISOString()))}</div></div></div>
    ${note ? `<p class="muted">${esc(note)}</p>` : ''}
    <table><thead><tr>${cols.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((v) => `<td class="${typeof v === 'number' ? 'n' : ''}">${typeof v === 'number' ? fmt(v) : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  return a4Shell(title, body);
}

export function moveLabel(t: string) {
  return MOVE[t]?.label ?? t;
}
