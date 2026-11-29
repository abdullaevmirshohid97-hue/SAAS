import { useCallback } from 'react';
import { toast } from 'sonner';

import type { Row } from '../api';
import { useApp } from '../ctx';
import { printA4, printLabels, printReceiptHtml } from './printer';
import {
  documentA4Html,
  labelHtml,
  receiptHtml,
  shiftReportHtml,
  statementA4Html,
  tableA4Html,
  type Company,
} from './templates';

/** Chop etish — shu qurilma sozlamasi va kompaniya rekvizitlari bilan. */
export function usePrint() {
  const { ctx, device } = useApp();
  const company: Company = {
    company_name: ctx.settings.company_name || ctx.tenant.name,
    legal_name: ctx.settings.legal_name,
    inn: ctx.settings.inn,
    address: ctx.settings.address,
    phone: ctx.settings.phone,
    receipt_header: ctx.settings.receipt_header,
    receipt_footer: ctx.settings.receipt_footer,
    receipt_show_qr: ctx.settings.receipt_show_qr,
    vat_rate: ctx.settings.vat_rate,
    vat_included: ctx.settings.vat_included,
  };

  const guard = useCallback(async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      toast.error(`Chop etilmadi: ${(e as Error).message ?? e}`);
    }
  }, []);

  return {
    company,
    receipt: (r: Row, opts: { copy?: boolean } = {}) =>
      guard(() =>
        printReceiptHtml(
          receiptHtml(r, company, {
            width_mm: device.receipt.width_mm,
            font_scale: device.receipt.font_scale,
            copy: opts.copy,
          }),
          device.receipt,
        ),
      ),
    receiptPreviewHtml: (r: Row) =>
      receiptHtml(r, company, {
        width_mm: device.receipt.width_mm,
        font_scale: device.receipt.font_scale,
      }),
    shift: (s: Row) =>
      guard(() =>
        printReceiptHtml(shiftReportHtml(s, company, device.receipt.width_mm), device.receipt),
      ),
    document: (d: Row) => guard(() => printA4(documentA4Html(d, company), device.a4)),
    statement: (s: Row) => guard(() => printA4(statementA4Html(s, company), device.a4)),
    table: (title: string, cols: string[], rows: Array<Array<string | number>>, note?: string) =>
      guard(() => printA4(tableA4Html(title, cols, rows, company, note), device.a4)),
    labels: (
      items: Array<{
        name: string;
        sku: string;
        barcode: string | null;
        price?: number | null;
        copies: number;
      }>,
    ) =>
      guard(async () => {
        const flat = items.flatMap((i) => Array.from({ length: Math.max(0, i.copies) }, () => i));
        const o = device.label;
        await printLabels(
          (i) => labelHtml([flat[i]!], o, true),
          flat.length,
          labelHtml(flat, o),
          o,
        );
      }),
  };
}
