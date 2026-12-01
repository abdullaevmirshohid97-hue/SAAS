import { saveBlob, type ReportDoc, type ReportFormat } from './model';

/** Hujjatni tanlangan formatda yasab, yuklab beradi (kutubxonalar shu payt yuklanadi). */
export async function downloadReport(doc: ReportDoc, format: ReportFormat): Promise<void> {
  const blob =
    format === 'xlsx'
      ? await (await import('./xlsx')).renderXlsx(doc)
      : await (await import('./pdf')).renderPdf(doc);
  saveBlob(blob, `${doc.fileName}.${format}`);
}
