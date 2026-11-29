// Excel (xlsx) — eksport va import. Kutubxona kerak bo'lganda yuklanadi.

export async function exportXlsx(
  filename: string,
  rows: Array<Record<string, unknown>>,
  sheet = 'Ma’lumot',
) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet.slice(0, 31));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

/** Sarlavha nomlari (o'zbek/rus/ingliz) → import kalitlari. */
const HEADER_ALIASES: Record<string, string[]> = {
  sku: ['sku', 'artikul', 'артикул', 'kod', 'код', 'code'],
  barcode: ['barcode', 'shtrix-kod', 'shtrixkod', 'shtrix kod', 'штрихкод', 'штрих-код', 'ean'],
  name: ['name', 'nomi', 'mahsulot', 'nomlanishi', 'наименование', 'название', 'товар'],
  category: ['category', 'kategoriya', 'категория', 'guruh', 'группа'],
  brand: ['brand', 'brend', 'бренд', 'ishlab chiqaruvchi', 'производитель'],
  unit: ['unit', 'birlik', "o'lchov", 'o‘lchov', 'ед', 'ед.изм', 'единица'],
  purchase_price: [
    'purchase_price',
    'kirim narxi',
    'tannarx',
    'закупочная цена',
    'себестоимость',
    'цена закупки',
  ],
  sale_price: [
    'sale_price',
    'sotuv narxi',
    'narx',
    'chakana narx',
    'цена',
    'розничная цена',
    'цена продажи',
  ],
  wholesale_price: ['wholesale_price', 'ulgurji narx', 'оптовая цена', 'опт'],
  min_qty: ['min_qty', 'min', 'minimal qoldiq', 'мин. остаток', 'минимум'],
  mxik_code: ['mxik', 'mxik_code', 'ikpu', 'икпу', 'мхик'],
  vat_rate: ['vat', 'qqs', 'ндс', 'vat_rate'],
  quantity: ['quantity', 'qoldiq', 'miqdor', 'soni', 'остаток', 'количество', 'кол-во'],
};

function keyFor(header: string): string | null {
  const h = header.trim().toLowerCase().replace(/\s+/g, ' ');
  for (const [k, list] of Object.entries(HEADER_ALIASES)) if (list.includes(h)) return k;
  return null;
}

export async function readProductsXlsx(
  file: File,
): Promise<{ rows: Array<Record<string, unknown>>; unknown: string[] }> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]!]!;
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null, raw: true });
  const unknown = new Set<string>();
  const rows = raw.map((r) => {
    const out: Record<string, unknown> = {};
    for (const [h, v] of Object.entries(r)) {
      const k = keyFor(h);
      if (k) out[k] = v;
      else unknown.add(h);
    }
    return out;
  });
  return {
    rows: rows.filter((r) => Object.values(r).some((v) => v !== null && v !== '')),
    unknown: [...unknown],
  };
}

export async function downloadProductTemplate() {
  await exportXlsx('mahsulotlar-shablon.xlsx', [
    {
      SKU: 'P-001',
      'Shtrix-kod': '4780000000017',
      Nomi: 'Shakar 1 kg',
      Kategoriya: 'Oziq-ovqat',
      Brend: '',
      Birlik: 'dona',
      'Kirim narxi': 9000,
      'Sotuv narxi': 12000,
      'Ulgurji narx': 11000,
      Min: 10,
      MXIK: '',
      QQS: 12,
      Qoldiq: 100,
    },
  ]);
}
