import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';

import { assertWarehouse, hasPerm, requirePerm, type Actor } from './warehouse-access';
import { auditEvent, nextSequence, num, parseInput, WarehouseTenantDb } from './warehouse-db';
import { reversePaymentInTx, WarehouseDocumentsService } from './warehouse-documents.service';
import {
  CashAccountInput,
  CheckoutInput,
  CustomerInput,
  CustomerPatch,
  dateStr,
  PaymentInput,
  ReturnInput,
  ShiftCloseInput,
  ShiftOpenInput,
  SupplierInput,
  SupplierPatch,
  TransferInput,
} from './warehouse-inputs';
import {
  agingBuckets,
  c4,
  discountPct,
  docTotals,
  DOC_PREFIX,
  formatDocNumber,
  lineAmount,
  m2,
  settle,
  tashkentToday,
} from './warehouse-posting';
import { publicSettings, WarehouseSettingsService } from './warehouse-settings';

// =============================================================================
// Pul: kontragentlar (qarz daftari), kassa hisoblari, to'lovlar, smena, POS.
// Ishora: party_ledger.amount > 0 — xaridor bizga qarz / biz yetkazib beruvchiga qarz.
// =============================================================================

type PartyType = 'customer' | 'supplier';
const PARTY_TABLE: Record<PartyType, string> = { customer: 'customers', supplier: 'suppliers' };

@Injectable()
export class WarehouseMoneyService {
  constructor(
    private readonly db: WarehouseTenantDb,
    private readonly docs: WarehouseDocumentsService,
    private readonly settingsSvc: WarehouseSettingsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Kontragentlar
  // ---------------------------------------------------------------------------
  async listParties(a: Actor, type: PartyType, query: Record<string, string | undefined>) {
    requirePerm(a, 'parties.view');
    const f = z
      .object({
        q: z.string().trim().max(100).optional(),
        debt: z.enum(['1', '0']).optional(),
        active: z.enum(['1', '0', 'all']).default('1'),
        limit: z.coerce.number().int().min(1).max(1000).default(200),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(query);
    const t = PARTY_TABLE[type];
    const extra =
      type === 'customer'
        ? ', x.credit_limit, x.price_type'
        : `, x.legal_name, x.contact_person, x.phone2, x.bank_name, x.bank_account, x.mfo, x.vat_code,
           x.contract_no, to_char(x.contract_date, 'YYYY-MM-DD') AS contract_date,
           to_char(x.contract_until, 'YYYY-MM-DD') AS contract_until,
           (SELECT count(*)::int FROM media md WHERE md.owner_type = 'supplier' AND md.owner_id = x.id
               AND md.deleted_at IS NULL) AS file_count,
           to_char((SELECT max(d.doc_date) FROM stock_documents d WHERE d.supplier_id = x.id
               AND d.doc_type = 'receipt' AND d.status = 'posted'), 'YYYY-MM-DD') AS last_receipt_on`;
    const rows = await this.db.query(
      a.tenantId,
      `SELECT x.id, x.code, x.name, x.tax_id, x.phone, x.email, x.address, x.note, x.is_active,
              x.payment_terms_days ${extra},
              COALESCE(b.balance, 0) AS balance, to_char(b.last_at, 'YYYY-MM-DD') AS last_at,
              count(*) OVER()::int AS total_count
         FROM ${t} x
         LEFT JOIN (SELECT party_id, sum(amount) AS balance, max(occurred_on) AS last_at FROM party_ledger
                     WHERE party_type = $1 GROUP BY party_id) b ON b.party_id = x.id
        WHERE ($2::text IS NULL OR x.name ILIKE '%' || $2 || '%' OR x.phone ILIKE '%' || $2 || '%'
               OR x.code ILIKE $2 || '%' OR x.tax_id = $2)
          AND ($3::boolean IS NULL OR (COALESCE(b.balance, 0) <> 0) = $3)
          AND ($4 = 'all' OR x.is_active = ($4 = '1'))
          ${type === 'customer' ? "AND x.code IS DISTINCT FROM 'WALKIN'" : ''}
        ORDER BY ${f.debt === '1' ? 'COALESCE(b.balance, 0) DESC,' : ''} x.name
        LIMIT $5 OFFSET $6`,
      [type, f.q || null, f.debt ? f.debt === '1' : null, f.active, f.limit, f.offset],
    );
    return { items: rows, total: (rows[0]?.total_count as number | undefined) ?? 0 };
  }

  async saveParty(a: Actor, type: PartyType, id: string | null, body: unknown) {
    requirePerm(a, 'parties.manage');
    const t = PARTY_TABLE[type];
    return this.db.tx(a.tenantId, async (c) => {
      let row: Record<string, unknown>;
      try {
        if (id) {
          const v = parseInput(type === 'customer' ? CustomerPatch : SupplierPatch, body) as Record<
            string,
            unknown
          >;
          const keys = Object.keys(v);
          if (!keys.length) throw new BadRequestException("O'zgartirish yo'q");
          if (v.email === '') v.email = null;
          const cur = await c.query(`SELECT code FROM ${t} WHERE id = $1`, [id]);
          if (!cur.rows[0]) throw new NotFoundException('Topilmadi');
          if (cur.rows[0].code === 'WALKIN')
            throw new ForbiddenException('Chakana xaridorni o‘zgartirib bo‘lmaydi');
          const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
          const r = await c.query(
            `UPDATE ${t} SET ${sets}, updated_at = now() WHERE id = $1 RETURNING *`,
            [id, ...keys.map((k) => v[k] ?? null)],
          );
          row = r.rows[0];
        } else {
          const v = parseInput(type === 'customer' ? CustomerInput : SupplierInput, body) as Record<
            string,
            unknown
          >;
          if (v.email === '') v.email = null;
          const cols = Object.keys(v);
          const r = await c.query(
            `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
            cols.map((k) => v[k] ?? null),
          );
          row = r.rows[0];
        }
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new ConflictException('Bu kod allaqachon bor');
        throw e;
      }
      await auditEvent(
        c,
        a.userId,
        `${type}.${id ? 'updated' : 'created'}`,
        t,
        row.id as string,
        row,
      );
      return row;
    });
  }

  /** Akt sverka: davr boshidagi qoldiq + yozuvlar + oxiridagi qoldiq + qarz yoshi. */
  async statement(
    a: Actor,
    type: PartyType,
    id: string,
    query: Record<string, string | undefined>,
  ) {
    requirePerm(a, 'parties.view');
    const today = tashkentToday();
    const f = z
      .object({ from: dateStr.default(`${today.slice(0, 7)}-01`), to: dateStr.default(today) })
      .parse(query);
    return this.db.pool(a.tenantId, async (pool) => {
      // DATE ustunlari matn bo'lib ketadi: pg ularni server vaqt mintaqasidagi Date qiladi va
      // JSON'da UTC'ga o'tib, Toshkentda bir kun orqaga siljiydi (shartnoma sanasi).
      const dates =
        type === 'supplier'
          ? `, to_char(contract_date, 'YYYY-MM-DD') AS contract_date,
             to_char(contract_until, 'YYYY-MM-DD') AS contract_until`
          : '';
      const party = await pool.query(`SELECT *${dates} FROM ${PARTY_TABLE[type]} WHERE id = $1`, [
        id,
      ]);
      if (!party.rows[0]) throw new NotFoundException('Topilmadi');
      const opening = await pool.query<{ s: string }>(
        `SELECT COALESCE(sum(amount), 0) AS s FROM party_ledger WHERE party_type = $1 AND party_id = $2 AND occurred_on < $3`,
        [type, id, f.from],
      );
      const entries = await pool.query(
        `SELECT pl.id, to_char(pl.occurred_on, 'YYYY-MM-DD') AS occurred_on, pl.entry_type, pl.amount, pl.note,
                pl.document_id, d.number AS document_number, d.doc_type, pl.payment_id, pm.number AS payment_number,
                ca.name AS account_name, pl.created_at
           FROM party_ledger pl
           LEFT JOIN stock_documents d ON d.id = pl.document_id
           LEFT JOIN payments pm ON pm.id = pl.payment_id
           LEFT JOIN cash_accounts ca ON ca.id = pm.cash_account_id
          WHERE pl.party_type = $1 AND pl.party_id = $2 AND pl.occurred_on BETWEEN $3 AND $4
          ORDER BY pl.occurred_on, pl.created_at`,
        [type, id, f.from, f.to],
      );
      const all = await pool.query<{ d: string; amount: string }>(
        `SELECT to_char(occurred_on, 'YYYY-MM-DD') AS d, amount FROM party_ledger WHERE party_type = $1 AND party_id = $2`,
        [type, id],
      );
      const openingBal = num(opening.rows[0]?.s);
      let run = openingBal;
      const items = entries.rows.map((e) => {
        run = m2(run + num(e.amount));
        return { ...e, balance: run };
      });
      const debit = m2(entries.rows.reduce((s, e) => s + Math.max(0, num(e.amount)), 0));
      const credit = m2(entries.rows.reduce((s, e) => s + Math.max(0, -num(e.amount)), 0));
      const { settings } = await this.settingsSvc.get(a.tenantId);
      return {
        party: party.rows[0],
        type,
        from: f.from,
        to: f.to,
        opening: openingBal,
        debit,
        credit,
        closing: m2(openingBal + debit - credit),
        entries: items,
        aging: agingBuckets(
          all.rows.map((r) => ({ date: r.d, amount: num(r.amount) })),
          today,
        ),
        company: publicSettings(settings),
      };
    });
  }

  /** Qarzlar hisoboti (debitor/kreditor) — yosh bo'yicha. */
  async debts(a: Actor, type: PartyType) {
    requirePerm(a, 'parties.view');
    const today = tashkentToday();
    const rows = await this.db.query<{ party_id: string; d: string; amount: string }>(
      a.tenantId,
      `SELECT party_id, to_char(occurred_on, 'YYYY-MM-DD') AS d, amount FROM party_ledger
        WHERE party_type = $1 AND party_id IN (SELECT party_id FROM party_ledger WHERE party_type = $1
                                               GROUP BY party_id HAVING sum(amount) <> 0)`,
      [type],
    );
    const byParty = new Map<string, Array<{ date: string; amount: number }>>();
    for (const r of rows) {
      const arr = byParty.get(r.party_id) ?? [];
      arr.push({ date: r.d, amount: num(r.amount) });
      byParty.set(r.party_id, arr);
    }
    if (!byParty.size)
      return { items: [], totals: { balance: 0, current: 0, d30: 0, d60: 0, d90: 0 } };
    const parties = await this.db.query<{
      id: string;
      name: string;
      phone: string | null;
      credit_limit?: string;
    }>(
      a.tenantId,
      `SELECT id, name, phone ${type === 'customer' ? ', credit_limit' : ''} FROM ${PARTY_TABLE[type]} WHERE id = ANY($1::uuid[])`,
      [[...byParty.keys()]],
    );
    const items = parties
      .map((p) => ({ ...p, ...agingBuckets(byParty.get(p.id) ?? [], today) }))
      .sort((x, y) => y.balance - x.balance);
    const totals = items.reduce(
      (t, i) => ({
        balance: m2(t.balance + i.balance),
        current: m2(t.current + i.current),
        d30: m2(t.d30 + i.d30),
        d60: m2(t.d60 + i.d60),
        d90: m2(t.d90 + i.d90),
      }),
      { balance: 0, current: 0, d30: 0, d60: 0, d90: 0 },
    );
    return { items, totals };
  }

  // ---------------------------------------------------------------------------
  // Kassa hisoblari
  // ---------------------------------------------------------------------------
  async listAccounts(a: Actor) {
    const withBalance = hasPerm(a, 'cash.view');
    const rows = await this.db.query(
      a.tenantId,
      `SELECT ca.id, ca.code, ca.name, ca.kind, ca.currency, ca.is_active, ca.sort_order
              ${
                withBalance
                  ? `, COALESCE((SELECT sum(CASE WHEN p.direction = 'in' THEN p.amount_currency ELSE -p.amount_currency END)
                                  FROM payments p WHERE p.cash_account_id = ca.id), 0) AS balance`
                  : ''
              }
         FROM cash_accounts ca ORDER BY ca.sort_order, ca.name`,
    );
    return rows;
  }

  async saveAccount(a: Actor, id: string | null, body: unknown) {
    requirePerm(a, 'settings.manage');
    const v = parseInput(id ? CashAccountInput.partial() : CashAccountInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      try {
        const r = id
          ? await c.query(
              `UPDATE cash_accounts SET name = COALESCE($2, name), kind = COALESCE($3, kind),
                  is_active = COALESCE($4, is_active) WHERE id = $1 RETURNING *`,
              [id, v.name ?? null, v.kind ?? null, v.is_active ?? null],
            )
          : await c.query(
              `INSERT INTO cash_accounts (code, name, kind, currency, is_active, sort_order)
               VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(max(sort_order), 0) + 1 FROM cash_accounts)) RETURNING *`,
              [v.code, v.name, v.kind, v.currency ?? 'UZS', v.is_active ?? true],
            );
        if (!r.rows[0]) throw new NotFoundException('Hisob topilmadi');
        await auditEvent(
          c,
          a.userId,
          id ? 'cash_account.updated' : 'cash_account.created',
          'cash_accounts',
          r.rows[0].id,
          v,
        );
        return r.rows[0];
      } catch (e) {
        if ((e as { code?: string }).code === '23505')
          throw new ConflictException('Bu kod allaqachon bor');
        throw e;
      }
    });
  }

  // ---------------------------------------------------------------------------
  // To'lovlar
  // ---------------------------------------------------------------------------
  async listPayments(a: Actor, query: Record<string, string | undefined>) {
    requirePerm(a, 'cash.view');
    const today = tashkentToday();
    const f = z
      .object({
        from: dateStr.default(today),
        to: dateStr.default(today),
        account_id: z.string().uuid().optional(),
        kind: z.string().max(30).optional(),
        shift_id: z.string().uuid().optional(),
        party_id: z.string().uuid().optional(),
        limit: z.coerce.number().int().min(1).max(1000).default(200),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(query);
    const rows = await this.db.query(
      a.tenantId,
      `SELECT p.id, p.number, p.direction, p.kind, p.status, p.amount, p.amount_currency, p.currency, p.rate,
              to_char(p.occurred_on, 'YYYY-MM-DD') AS occurred_on, p.category, p.note, p.created_at, p.reverses_id,
              p.party_type, p.party_id, COALESCE(cu.name, su.name) AS party_name,
              p.document_id, d.number AS document_number, ca.name AS account_name, ca.kind AS account_kind,
              u.full_name AS created_by_name, count(*) OVER()::int AS total_count
         FROM payments p
         JOIN cash_accounts ca ON ca.id = p.cash_account_id
         LEFT JOIN customers cu ON p.party_type = 'customer' AND cu.id = p.party_id
         LEFT JOIN suppliers su ON p.party_type = 'supplier' AND su.id = p.party_id
         LEFT JOIN stock_documents d ON d.id = p.document_id
         LEFT JOIN warehouse_users u ON u.user_id = p.created_by
        WHERE p.occurred_on BETWEEN $1 AND $2
          AND ($3::uuid IS NULL OR p.cash_account_id = $3)
          AND ($4::text IS NULL OR p.kind = $4)
          AND ($5::uuid IS NULL OR p.shift_id = $5)
          AND ($6::uuid IS NULL OR p.party_id = $6)
        ORDER BY p.created_at DESC
        LIMIT $7 OFFSET $8`,
      [
        f.from,
        f.to,
        f.account_id ?? null,
        f.kind ?? null,
        f.shift_id ?? null,
        f.party_id ?? null,
        f.limit,
        f.offset,
      ],
    );
    const sums = await this.db.query(
      a.tenantId,
      `SELECT ca.id, ca.name, ca.currency,
              COALESCE(sum(p.amount_currency) FILTER (WHERE p.direction = 'in'), 0) AS income,
              COALESCE(sum(p.amount_currency) FILTER (WHERE p.direction = 'out'), 0) AS expense
         FROM cash_accounts ca LEFT JOIN payments p ON p.cash_account_id = ca.id AND p.occurred_on BETWEEN $1 AND $2
        GROUP BY ca.id ORDER BY ca.sort_order`,
      [f.from, f.to],
    );
    return {
      items: rows,
      total: (rows[0]?.total_count as number | undefined) ?? 0,
      by_account: sums,
    };
  }

  private async account(c: PoolClient, id: string) {
    const r = await c.query<{
      id: string;
      kind: string;
      currency: string;
      is_active: boolean;
      name: string;
    }>('SELECT id, kind, currency, is_active, name FROM cash_accounts WHERE id = $1', [id]);
    const acc = r.rows[0];
    if (!acc || !acc.is_active)
      throw new BadRequestException({
        error: 'ACCOUNT_NOT_FOUND',
        message: 'Kassa hisobi topilmadi',
      });
    return acc;
  }

  private async openShiftId(c: PoolClient, userId: string): Promise<string | null> {
    const r = await c.query<{ id: string }>(
      `SELECT id FROM cash_shifts WHERE user_id = $1 AND status = 'open'`,
      [userId],
    );
    return r.rows[0]?.id ?? null;
  }

  /** Bitta to'lov yozuvi + kontragent hisobi + hujjat to'langan summasi (tranzaksiya ichida). */
  async insertPayment(
    c: PoolClient,
    a: Actor,
    p: {
      direction: 'in' | 'out';
      kind: string;
      accountId: string;
      amount: number;
      currency?: string;
      rate?: number;
      partyType?: PartyType | null;
      partyId?: string | null;
      documentId?: string | null;
      category?: string | null;
      note?: string | null;
      occurredOn?: string;
      shiftId?: string | null;
      transferGroup?: string | null;
    },
  ): Promise<{ id: string; number: string }> {
    const acc = await this.account(c, p.accountId);
    const currency = p.currency ?? 'UZS';
    if (currency !== acc.currency) {
      throw new BadRequestException({
        error: 'CURRENCY_MISMATCH',
        message: `${acc.name} hisobi ${acc.currency} da — to‘lov valyutasi mos emas`,
      });
    }
    const rate = currency === 'UZS' ? 1 : (p.rate ?? 1);
    const amountCur = m2(p.amount);
    const amountBase = m2(amountCur * rate);
    if (amountCur <= 0) throw new BadRequestException('Summa 0 dan katta bo‘lsin');
    const today = tashkentToday();
    const on = p.occurredOn ?? today;
    if (on > today)
      throw new BadRequestException({ error: 'FUTURE_DATE', message: 'Kelajak sana bo‘lmaydi' });
    const year = Number(on.slice(0, 4));
    const number = formatDocNumber(
      DOC_PREFIX.payment!,
      year,
      await nextSequence(c, 'payment', year),
    );
    const r = await c.query<{ id: string }>(
      `INSERT INTO payments (number, direction, kind, cash_account_id, amount, currency, rate, amount_currency,
          party_type, party_id, document_id, transfer_group, category, note, occurred_on, shift_id, device_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
      [
        number,
        p.direction,
        p.kind,
        p.accountId,
        amountBase,
        currency,
        rate,
        amountCur,
        p.partyType ?? null,
        p.partyId ?? null,
        p.documentId ?? null,
        p.transferGroup ?? null,
        p.category ?? null,
        p.note ?? null,
        on,
        p.shiftId ?? null,
        a.device?.id ?? null,
        a.userId,
      ],
    );
    const id = r.rows[0]!.id;
    if (p.partyType && p.partyId) {
      // Xaridor: u to'lasa (in) qarzi kamayadi (−), biz qaytarsak (out) oshadi (+).
      // Yetkazib beruvchi: biz to'lasak (out) qarzimiz kamayadi (−), u qaytarsa (in) oshadi (+).
      const sign =
        p.partyType === 'customer'
          ? p.direction === 'in'
            ? -1
            : 1
          : p.direction === 'out'
            ? -1
            : 1;
      await c.query(
        `INSERT INTO party_ledger (party_type, party_id, entry_type, amount, payment_id, document_id, occurred_on, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          p.partyType,
          p.partyId,
          p.kind,
          sign * amountBase,
          id,
          p.documentId ?? null,
          on,
          p.note ?? number,
          a.userId,
        ],
      );
    }
    if (p.documentId) {
      const sign = p.direction === 'in' ? 1 : -1;
      await c.query(
        `UPDATE stock_documents SET paid_base = GREATEST(0, paid_base + $2), updated_at = now() WHERE id = $1`,
        [p.documentId, sign * amountBase],
      );
    }
    return { id, number };
  }

  async createPayment(a: Actor, body: unknown) {
    requirePerm(a, 'cash.manage');
    const v = parseInput(PaymentInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      const partyType: PartyType | null =
        v.kind === 'customer_payment'
          ? 'customer'
          : v.kind === 'supplier_payment'
            ? 'supplier'
            : null;
      if (partyType && v.party_id) {
        const ex = await c.query(`SELECT code FROM ${PARTY_TABLE[partyType]} WHERE id = $1`, [
          v.party_id,
        ]);
        if (!ex.rows[0]) throw new BadRequestException('Kontragent topilmadi');
        if (ex.rows[0].code === 'WALKIN')
          throw new BadRequestException('Chakana xaridorga to‘lov yozilmaydi');
      }
      const { settings } = await this.settingsSvc.getInTx(c);
      const res = await this.insertPayment(c, a, {
        direction: v.kind === 'customer_payment' || v.kind === 'income' ? 'in' : 'out',
        kind: v.kind,
        accountId: v.cash_account_id,
        amount: v.amount,
        currency: v.currency,
        rate: v.currency === 'UZS' ? 1 : (v.rate ?? settings.usd_rate),
        partyType,
        partyId: partyType ? v.party_id : null,
        documentId: v.document_id ?? null,
        category: v.category ?? null,
        note: v.note ?? null,
        occurredOn: v.occurred_on,
        shiftId: await this.openShiftId(c, a.userId),
      });
      await auditEvent(c, a.userId, 'payment.created', 'payments', res.id, v);
      return res;
    });
  }

  async transfer(a: Actor, body: unknown) {
    requirePerm(a, 'cash.manage');
    const v = parseInput(TransferInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      const from = await this.account(c, v.from_account_id);
      const to = await this.account(c, v.to_account_id);
      if (from.currency !== to.currency)
        throw new BadRequestException('Turli valyutadagi hisoblar orasida o‘tkazilmaydi');
      const bal = await c.query<{ b: string }>(
        `SELECT COALESCE(sum(CASE WHEN direction = 'in' THEN amount_currency ELSE -amount_currency END), 0) AS b
           FROM payments WHERE cash_account_id = $1`,
        [from.id],
      );
      if (num(bal.rows[0]?.b) + 0.004 < v.amount) {
        throw new BadRequestException({
          error: 'INSUFFICIENT_FUNDS',
          message: `${from.name}: mablag‘ yetmaydi`,
        });
      }
      const group = (await c.query<{ g: string }>('SELECT gen_random_uuid() AS g')).rows[0]!.g;
      const shiftId = await this.openShiftId(c, a.userId);
      const note = v.note ?? `${from.name} → ${to.name}`;
      const out = await this.insertPayment(c, a, {
        direction: 'out',
        kind: 'transfer',
        accountId: from.id,
        amount: v.amount,
        currency: from.currency,
        transferGroup: group,
        note,
        shiftId,
      });
      const inn = await this.insertPayment(c, a, {
        direction: 'in',
        kind: 'transfer',
        accountId: to.id,
        amount: v.amount,
        currency: to.currency,
        transferGroup: group,
        note,
        shiftId,
      });
      await auditEvent(c, a.userId, 'payment.transfer', 'payments', out.id, { ...v, in: inn.id });
      return { out, in: inn };
    });
  }

  async cancelPayment(a: Actor, id: string, reason: string) {
    requirePerm(a, 'cash.manage');
    return this.db.tx(a.tenantId, async (c) => {
      const p = await c.query<{ kind: string; transfer_group: string | null }>(
        'SELECT kind, transfer_group FROM payments WHERE id = $1',
        [id],
      );
      if (!p.rows[0]) throw new NotFoundException('To‘lov topilmadi');
      if (p.rows[0].kind === 'sale' || p.rows[0].kind === 'refund') {
        throw new ConflictException({
          error: 'USE_DOCUMENT_CANCEL',
          message: 'Sotuv to‘lovi sotuv hujjati bilan birga bekor qilinadi (storno)',
        });
      }
      const shiftId = await this.openShiftId(c, a.userId);
      const ids = p.rows[0].transfer_group
        ? (
            await c.query<{ id: string }>(
              'SELECT id FROM payments WHERE transfer_group = $1 AND reverses_id IS NULL ORDER BY direction',
              [p.rows[0].transfer_group],
            )
          ).rows.map((r) => r.id)
        : [id];
      for (const pid of ids) await reversePaymentInTx(c, a, pid, reason, shiftId);
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------------------
  // Smena (kassa)
  // ---------------------------------------------------------------------------
  async currentShift(a: Actor) {
    const rows = await this.db.query<{ id: string }>(
      a.tenantId,
      `SELECT id FROM cash_shifts WHERE user_id = $1 AND status = 'open'`,
      [a.userId],
    );
    if (!rows[0]) return null;
    return this.shiftReport(a, rows[0].id);
  }

  async openShift(a: Actor, body: unknown) {
    requirePerm(a, 'shifts.manage');
    const v = parseInput(ShiftOpenInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      if (await this.openShiftId(c, a.userId)) {
        throw new ConflictException({ error: 'SHIFT_OPEN', message: 'Sizda ochiq smena bor' });
      }
      const today = tashkentToday();
      const year = Number(today.slice(0, 4));
      const number = formatDocNumber(DOC_PREFIX.shift!, year, await nextSequence(c, 'shift', year));
      const wh = a.device
        ? ((
            await c.query<{ warehouse_id: string | null }>(
              'SELECT warehouse_id FROM devices WHERE id = $1',
              [a.device.id],
            )
          ).rows[0]?.warehouse_id ?? null)
        : null;
      const r = await c.query<{ id: string }>(
        `INSERT INTO cash_shifts (number, user_id, device_id, warehouse_id, opening_cash, note)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [number, a.userId, a.device?.id ?? null, wh, m2(v.opening_cash), v.note ?? null],
      );
      await auditEvent(c, a.userId, 'shift.opened', 'cash_shifts', r.rows[0]!.id, {
        number,
        opening_cash: v.opening_cash,
      });
      return { id: r.rows[0]!.id, number };
    });
  }

  private async shiftTotals(c: PoolClient | { query: PoolClient['query'] }, shiftId: string) {
    const byAcc = await c.query<{
      id: string;
      name: string;
      kind: string;
      currency: string;
      income: string;
      expense: string;
    }>(
      `SELECT ca.id, ca.name, ca.kind, ca.currency,
              COALESCE(sum(p.amount_currency) FILTER (WHERE p.direction = 'in'), 0) AS income,
              COALESCE(sum(p.amount_currency) FILTER (WHERE p.direction = 'out'), 0) AS expense
         FROM payments p JOIN cash_accounts ca ON ca.id = p.cash_account_id
        WHERE p.shift_id = $1 GROUP BY ca.id ORDER BY ca.sort_order`,
      [shiftId],
    );
    const docs = await c.query<{
      doc_type: string;
      status: string;
      n: string;
      total: string;
      discount: string;
    }>(
      `SELECT doc_type, status, count(*) AS n, COALESCE(sum(total_base), 0) AS total, COALESCE(sum(discount_total), 0) AS discount
         FROM stock_documents WHERE shift_id = $1 AND doc_type IN ('sale', 'return_in') GROUP BY doc_type, status`,
      [shiftId],
    );
    const pick = (t: string, s: string) =>
      docs.rows.find((d) => d.doc_type === t && d.status === s);
    const sales = pick('sale', 'posted');
    const salesCancelled = pick('sale', 'cancelled');
    const returns = pick('return_in', 'posted');
    const cash = byAcc.rows.filter((r) => r.kind === 'cash' && r.currency === 'UZS');
    return {
      accounts: byAcc.rows.map((r) => ({ ...r, net: m2(num(r.income) - num(r.expense)) })),
      sales_count: num(sales?.n) + num(salesCancelled?.n),
      sales_total: m2(num(sales?.total) + num(salesCancelled?.total)),
      cancelled_count: num(salesCancelled?.n),
      cancelled_total: m2(num(salesCancelled?.total)),
      returns_count: num(returns?.n),
      returns_total: m2(num(returns?.total)),
      discount_total: m2(num(sales?.discount)),
      cash_net: m2(cash.reduce((s, r) => s + num(r.income) - num(r.expense), 0)),
    };
  }

  async shiftReport(a: Actor, id: string) {
    return this.db.pool(a.tenantId, async (pool) => {
      const r = await pool.query(
        `SELECT s.*, u.full_name AS user_name, d.name AS device_name, w.name AS warehouse_name
           FROM cash_shifts s LEFT JOIN warehouse_users u ON u.user_id = s.user_id
           LEFT JOIN devices d ON d.id = s.device_id LEFT JOIN warehouses w ON w.id = s.warehouse_id
          WHERE s.id = $1`,
        [id],
      );
      const s = r.rows[0];
      if (!s) throw new NotFoundException('Smena topilmadi');
      if (s.user_id !== a.userId) requirePerm(a, 'cash.view');
      const totals =
        s.status === 'closed' && s.totals ? s.totals : await this.shiftTotals(pool, id);
      const expected = m2(num(s.opening_cash) + num(totals.cash_net));
      return {
        ...s,
        totals,
        expected_cash: s.status === 'closed' ? num(s.expected_cash) : expected,
      };
    });
  }

  async closeShift(a: Actor, id: string, body: unknown) {
    requirePerm(a, 'shifts.manage');
    const v = parseInput(ShiftCloseInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      const r = await c.query<{
        id: string;
        user_id: string;
        status: string;
        opening_cash: string;
        number: string;
      }>(
        'SELECT id, user_id, status, opening_cash, number FROM cash_shifts WHERE id = $1 FOR UPDATE',
        [id],
      );
      const s = r.rows[0];
      if (!s) throw new NotFoundException('Smena topilmadi');
      if (s.user_id !== a.userId) requirePerm(a, 'cash.manage');
      if (s.status !== 'open')
        throw new ConflictException({
          error: 'SHIFT_CLOSED',
          message: 'Smena allaqachon yopilgan',
        });
      const totals = await this.shiftTotals(c, id);
      const expected = m2(num(s.opening_cash) + totals.cash_net);
      await c.query(
        `UPDATE cash_shifts SET status = 'closed', closed_at = now(), closing_cash = $2, expected_cash = $3,
                totals = $4, note = COALESCE($5, note) WHERE id = $1`,
        [id, m2(v.closing_cash), expected, JSON.stringify(totals), v.note ?? null],
      );
      await auditEvent(c, a.userId, 'shift.closed', 'cash_shifts', id, {
        number: s.number,
        expected,
        closing: v.closing_cash,
        diff: m2(v.closing_cash - expected),
      });
      return {
        id,
        number: s.number,
        expected_cash: expected,
        closing_cash: m2(v.closing_cash),
        diff: m2(v.closing_cash - expected),
        totals,
      };
    });
  }

  async listShifts(a: Actor, query: Record<string, string | undefined>) {
    const f = z
      .object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        mine: z.enum(['1', '0']).optional(),
      })
      .parse(query);
    const all = hasPerm(a, 'cash.view') && f.mine !== '1';
    return this.db.query(
      a.tenantId,
      `SELECT s.id, s.number, s.status, s.opened_at, s.closed_at, s.opening_cash, s.closing_cash, s.expected_cash,
              s.totals, u.full_name AS user_name, d.name AS device_name
         FROM cash_shifts s LEFT JOIN warehouse_users u ON u.user_id = s.user_id
         LEFT JOIN devices d ON d.id = s.device_id
        WHERE ($1::boolean OR s.user_id = $2)
        ORDER BY s.opened_at DESC LIMIT $3`,
      [all, a.userId, f.limit],
    );
  }

  // ---------------------------------------------------------------------------
  // POS: sotish va vozvrat — bitta tranzaksiya (hujjat + jurnal + to'lov + qarz)
  // ---------------------------------------------------------------------------
  async checkout(a: Actor, body: unknown) {
    requirePerm(a, 'pos.sell');
    const x = parseInput(CheckoutInput, body);
    assertWarehouse(a, x.warehouse_id);
    return this.db.tx(a.tenantId, async (c) => {
      // Takroriy bosish / tarmoq qayta urinishi — ikkinchi sotuv yaratilmaydi.
      const dup = await c.query<{ id: string }>(
        'SELECT id FROM stock_documents WHERE idempotency_key = $1',
        [x.idempotency_key],
      );
      if (dup.rows[0]) return { ...(await this.receiptData(c, dup.rows[0].id)), replay: true };

      const { settings } = await this.settingsSvc.getInTx(c);
      const shiftId = await this.openShiftId(c, a.userId);
      if (!shiftId && settings.require_shift) {
        throw new BadRequestException({ error: 'SHIFT_REQUIRED', message: 'Avval smenani oching' });
      }
      const cust = x.customer_id
        ? await c.query<{
            id: string;
            code: string | null;
            name: string;
            credit_limit: string;
            price_type: string;
            is_active: boolean;
          }>(
            'SELECT id, code, name, credit_limit, price_type, is_active FROM customers WHERE id = $1',
            [x.customer_id],
          )
        : await c.query<{
            id: string;
            code: string | null;
            name: string;
            credit_limit: string;
            price_type: string;
            is_active: boolean;
          }>(
            "SELECT id, code, name, credit_limit, price_type, is_active FROM customers WHERE code = 'WALKIN'",
          );
      const customer = cust.rows[0];
      if (!customer)
        throw new BadRequestException({
          error: 'CUSTOMER_NOT_FOUND',
          message: 'Xaridor topilmadi',
        });
      const walkin = customer.code === 'WALKIN';
      const priceType = x.price_type ?? (customer.price_type as 'retail' | 'wholesale');

      const ids = [...new Set(x.lines.map((l) => l.product_id))];
      const prods = await c.query<{
        id: string;
        name: string;
        sale_price: string;
        wholesale_price: string | null;
        avg_cost: string | null;
      }>(
        `SELECT p.id, p.name, p.sale_price, p.wholesale_price, o.avg_cost
           FROM products p LEFT JOIN stock_onhand o ON o.product_id = p.id AND o.warehouse_id = $2
          WHERE p.id = ANY($1::uuid[])`,
        [ids, x.warehouse_id],
      );
      const pm = new Map(prods.rows.map((p) => [p.id, p]));
      for (const l of x.lines) {
        const p = pm.get(l.product_id);
        if (!p)
          throw new BadRequestException({
            error: 'PRODUCT_NOT_FOUND',
            message: 'Mahsulot topilmadi',
          });
        const list = num(
          priceType === 'wholesale' ? (p.wholesale_price ?? p.sale_price) : p.sale_price,
        );
        if (Math.abs(c4(l.price) - c4(list)) > 0.005) requirePerm(a, 'pos.price_edit');
        if (l.discount > m2(l.quantity * l.price) + 0.004) {
          throw new BadRequestException({
            error: 'BAD_DISCOUNT',
            message: `${p.name}: chegirma summadan katta`,
          });
        }
        if (l.discount > 0) requirePerm(a, 'pos.discount');
        const pct = discountPct(l.quantity, l.price, l.discount);
        if (pct > a.maxDiscountPct + 1e-6) {
          throw new ForbiddenException({
            error: 'DISCOUNT_LIMIT',
            message: `${p.name}: chegirma ${pct.toFixed(1)}% — limitingiz ${a.maxDiscountPct}%`,
          });
        }
        const net = l.quantity > 0 ? lineAmount(l.quantity, l.price, l.discount) / l.quantity : 0;
        const avg = num(p.avg_cost);
        if (avg > 0 && net + 1e-6 < avg && !hasPerm(a, 'pos.below_cost')) {
          throw new ForbiddenException({
            error: 'BELOW_COST',
            message: `${p.name}: narx tannarxdan past — menejer ruxsati kerak`,
          });
        }
      }
      const totals = docTotals(x.lines);
      const accounts = new Map<string, { kind: string; currency: string }>();
      for (const p of x.payments) {
        const acc = await this.account(c, p.cash_account_id);
        if (acc.currency !== 'UZS')
          throw new BadRequestException('Kassada faqat so‘mdagi hisoblar');
        accounts.set(p.cash_account_id, acc);
      }
      let st: { paid: number; change: number; debt: number };
      try {
        st = settle(
          totals.total,
          x.payments.map((p) => ({
            amount: p.amount,
            cash: accounts.get(p.cash_account_id)?.kind === 'cash',
          })),
        );
      } catch {
        throw new BadRequestException({
          error: 'OVERPAY',
          message: 'Karta/Click bilan ortiqcha to‘lab bo‘lmaydi',
        });
      }
      if (st.debt > 0.004) {
        if (walkin) {
          throw new BadRequestException({
            error: 'DEBT_WALKIN',
            message: 'Qarzga sotish uchun xaridorni tanlang',
          });
        }
        requirePerm(a, 'pos.credit');
        const limit = num(customer.credit_limit);
        if (limit > 0) {
          const bal = await c.query<{ b: string }>(
            "SELECT COALESCE(sum(amount), 0) AS b FROM party_ledger WHERE party_type = 'customer' AND party_id = $1",
            [customer.id],
          );
          const after = m2(num(bal.rows[0]?.b) + st.debt);
          if (after > limit + 0.004) {
            throw new BadRequestException({
              error: 'CREDIT_LIMIT',
              message: `${customer.name}: kredit limiti ${limit} — qarz ${after} bo‘lib qoladi`,
            });
          }
        }
      }

      const { id, number } = await this.docs.createInTx(
        c,
        a,
        {
          doc_type: 'sale',
          warehouse_id: x.warehouse_id,
          customer_id: customer.id,
          price_type: priceType,
          currency: 'UZS',
          extra_cost: 0,
          note: x.note ?? null,
          post: true,
          receive_now: true,
          lines: x.lines.map((l) => ({
            product_id: l.product_id,
            quantity: l.quantity,
            price: l.price,
            discount: l.discount,
            unit_label: l.unit_label ?? null,
            unit_factor: l.unit_factor,
            lot_id: l.lot_id ?? null,
            marking_codes: l.marking_codes ?? null,
          })),
        },
        {
          deviceId: a.device?.id ?? null,
          shiftId,
          idempotencyKey: x.idempotency_key,
          meta: { tendered: x.tendered ?? null, change: st.change, pos: true },
        },
      );
      await this.docs.postInTx(c, a, id, { skipPriceChecks: true, permChecked: true });

      // Qaytim naqd to'lovlardan ayiriladi (kassaga faqat haqiqatda qolgan pul yoziladi).
      let change = st.change;
      const applied = x.payments
        .map((p) => ({ ...p, cash: accounts.get(p.cash_account_id)?.kind === 'cash' }))
        .sort((p, q) => Number(q.cash) - Number(p.cash) || q.amount - p.amount)
        .map((p) => {
          if (!p.cash || change <= 0) return p;
          const take = Math.min(change, p.amount);
          change = m2(change - take);
          return { ...p, amount: m2(p.amount - take) };
        })
        .filter((p) => p.amount > 0.004);
      for (const p of applied) {
        await this.insertPayment(c, a, {
          direction: 'in',
          kind: 'sale',
          accountId: p.cash_account_id,
          amount: p.amount,
          partyType: walkin ? null : 'customer',
          partyId: walkin ? null : customer.id,
          documentId: id,
          note: number,
          shiftId,
        });
      }
      await auditEvent(c, a.userId, 'pos.checkout', 'stock_documents', id, {
        number,
        total: totals.total,
        paid: st.paid,
        debt: st.debt,
      });
      return { ...(await this.receiptData(c, id)), replay: false };
    });
  }

  async returnSale(a: Actor, body: unknown) {
    requirePerm(a, 'pos.return');
    const x = parseInput(ReturnInput, body);
    return this.db.tx(a.tenantId, async (c) => {
      const dup = await c.query<{ id: string }>(
        'SELECT id FROM stock_documents WHERE idempotency_key = $1',
        [x.idempotency_key],
      );
      if (dup.rows[0]) return { ...(await this.receiptData(c, dup.rows[0].id)), replay: true };
      const src = await c.query<{
        id: string;
        number: string;
        status: string;
        doc_type: string;
        warehouse_id: string;
        customer_id: string | null;
        currency: string;
        rate: string;
        created_by: string | null;
      }>(
        `SELECT id, number, status, doc_type, warehouse_id, customer_id, currency, rate, created_by
           FROM stock_documents WHERE id = $1`,
        [x.source_document_id],
      );
      const s = src.rows[0];
      if (!s || s.doc_type !== 'sale' || s.status !== 'posted') {
        throw new BadRequestException({
          error: 'BAD_SOURCE',
          message: 'Sotuv topilmadi yoki o‘tkazilmagan',
        });
      }
      assertWarehouse(a, s.warehouse_id);
      if (!hasPerm(a, 'sales.view_all') && s.created_by !== a.userId) {
        throw new ForbiddenException({
          error: 'PERMISSION_DENIED',
          message: 'Boshqa kassirning sotuvi',
        });
      }
      const { settings } = await this.settingsSvc.getInTx(c);
      const shiftId = await this.openShiftId(c, a.userId);
      if (!shiftId && settings.require_shift && x.refunds.length) {
        throw new BadRequestException({ error: 'SHIFT_REQUIRED', message: 'Avval smenani oching' });
      }
      const srcLines = await c.query<{
        id: string;
        product_id: string;
        quantity: string;
        amount: string;
        unit_label: string | null;
        unit_factor: string;
      }>(
        'SELECT id, product_id, quantity, amount, unit_label, unit_factor FROM stock_document_lines WHERE document_id = $1',
        [s.id],
      );
      const sl = new Map(srcLines.rows.map((l) => [l.id, l]));
      const lines = x.lines.map((l) => {
        const o = sl.get(l.source_line_id);
        if (!o)
          throw new BadRequestException({
            error: 'BAD_SOURCE',
            message: 'Qator bu sotuvga tegishli emas',
          });
        const unit = num(o.quantity) > 0 ? num(o.amount) / num(o.quantity) : 0;
        return {
          product_id: o.product_id,
          quantity: l.quantity,
          price: c4(unit),
          discount: 0,
          unit_label: o.unit_label,
          unit_factor: num(o.unit_factor) || 1,
          source_line_id: o.id,
        };
      });
      const { id, number } = await this.docs.createInTx(
        c,
        a,
        {
          doc_type: 'return_in',
          warehouse_id: s.warehouse_id,
          customer_id: s.customer_id,
          source_document_id: s.id,
          currency: s.currency as 'UZS' | 'USD',
          rate: num(s.rate) || 1,
          extra_cost: 0,
          reason: x.reason.slice(0, 60),
          note: x.reason,
          post: true,
          receive_now: true,
          lines,
        },
        { deviceId: a.device?.id ?? null, shiftId, idempotencyKey: x.idempotency_key },
      );
      await this.docs.postInTx(c, a, id, { permChecked: true });
      const doc = await c.query<{ total_base: string }>(
        'SELECT total_base FROM stock_documents WHERE id = $1',
        [id],
      );
      const value = num(doc.rows[0]?.total_base);
      const refund = m2(x.refunds.reduce((t, r) => t + r.amount, 0));
      const cust = s.customer_id
        ? (
            await c.query<{ code: string | null }>('SELECT code FROM customers WHERE id = $1', [
              s.customer_id,
            ])
          ).rows[0]
        : null;
      const walkin = !cust || cust.code === 'WALKIN';
      if (refund > value + 0.004) {
        throw new BadRequestException({
          error: 'REFUND_TOO_MUCH',
          message: `Qaytariladigan summa ${value} dan oshmaydi`,
        });
      }
      if (walkin && Math.abs(refund - value) > 0.004) {
        throw new BadRequestException({
          error: 'REFUND_REQUIRED',
          message: `Chakana xaridorga ${value} so‘m to‘liq qaytarilishi kerak`,
        });
      }
      for (const r of x.refunds) {
        await this.insertPayment(c, a, {
          direction: 'out',
          kind: 'refund',
          accountId: r.cash_account_id,
          amount: r.amount,
          partyType: walkin ? null : 'customer',
          partyId: walkin ? null : s.customer_id,
          documentId: id,
          note: `${number} (${s.number})`,
          shiftId,
        });
      }
      await auditEvent(c, a.userId, 'pos.return', 'stock_documents', id, {
        number,
        source: s.number,
        value,
        refund,
      });
      return { ...(await this.receiptData(c, id)), replay: false };
    });
  }

  /** Chek uchun to'liq ma'lumot (POS, qayta chop etish). */
  async receiptData(c: PoolClient | { query: PoolClient['query'] }, id: string) {
    const d = await c.query(
      `SELECT d.id, d.number, d.doc_type, d.status, to_char(d.doc_date, 'YYYY-MM-DD') AS doc_date, d.created_at,
              d.posted_at, d.subtotal, d.discount_total, d.total, d.total_base, d.paid_base, d.currency, d.meta,
              d.customer_id, cu.name AS customer_name, cu.code AS customer_code, cu.phone AS customer_phone,
              w.name AS warehouse_name, u.full_name AS cashier_name, sh.number AS shift_number,
              src.number AS source_number
         FROM stock_documents d JOIN warehouses w ON w.id = d.warehouse_id
         LEFT JOIN customers cu ON cu.id = d.customer_id
         LEFT JOIN warehouse_users u ON u.user_id = d.created_by
         LEFT JOIN cash_shifts sh ON sh.id = d.shift_id
         LEFT JOIN stock_documents src ON src.id = d.source_document_id
        WHERE d.id = $1`,
      [id],
    );
    const lines = await c.query(
      `SELECT li.id, li.line_no, li.product_id, p.name AS product_name, p.sku, p.barcode, p.base_unit, p.mxik_code,
              p.package_code, COALESCE(p.vat_rate, NULL) AS vat_rate, li.quantity, li.unit_label, li.unit_factor,
              li.price, li.discount, li.amount
         FROM stock_document_lines li JOIN products p ON p.id = li.product_id
        WHERE li.document_id = $1 ORDER BY li.line_no`,
      [id],
    );
    const pays = await c.query(
      `SELECT p.id, p.direction, p.amount, ca.name AS account_name, ca.kind AS account_kind
         FROM payments p JOIN cash_accounts ca ON ca.id = p.cash_account_id
        WHERE p.document_id = $1 AND p.reverses_id IS NULL ORDER BY p.created_at`,
      [id],
    );
    const doc = d.rows[0];
    if (!doc) throw new NotFoundException('Hujjat topilmadi');
    let customerBalance: number | null = null;
    if (doc.customer_id && doc.customer_code !== 'WALKIN') {
      const b = await c.query<{ b: string }>(
        "SELECT COALESCE(sum(amount), 0) AS b FROM party_ledger WHERE party_type = 'customer' AND party_id = $1",
        [doc.customer_id],
      );
      customerBalance = num(b.rows[0]?.b);
    }
    return { ...doc, lines: lines.rows, payments: pays.rows, customer_balance: customerBalance };
  }

  async receipt(a: Actor, id: string) {
    requirePerm(a, 'pos.sell');
    return this.db.pool(a.tenantId, async (pool) => {
      const r = await this.receiptData(pool, id);
      const own = await pool.query<{ created_by: string | null; warehouse_id: string }>(
        'SELECT created_by, warehouse_id FROM stock_documents WHERE id = $1',
        [id],
      );
      assertWarehouse(a, own.rows[0]?.warehouse_id);
      if (!hasPerm(a, 'sales.view_all') && own.rows[0]?.created_by !== a.userId) {
        throw new ForbiddenException({
          error: 'PERMISSION_DENIED',
          message: 'Bu chekni ko‘rish huquqi yo‘q',
        });
      }
      return r;
    });
  }

  /** Chek QR'idan (SKLAD:<raqam>) yoki raqamdan sotuvni topish — vozvrat uchun. */
  async findSale(a: Actor, code: string) {
    requirePerm(a, 'pos.return');
    const number = code
      .trim()
      .replace(/^SKLAD:/i, '')
      .toUpperCase();
    const rows = await this.db.query<{ id: string }>(
      a.tenantId,
      `SELECT id FROM stock_documents WHERE doc_type = 'sale' AND (upper(number) = $1 OR id::text = lower($1)) LIMIT 1`,
      [number],
    );
    if (!rows[0])
      throw new NotFoundException({
        error: 'SALE_NOT_FOUND',
        message: `Sotuv topilmadi: ${number}`,
      });
    return this.db.pool(a.tenantId, async (pool) => {
      const r = await this.receiptData(pool, rows[0]!.id);
      const ret = await pool.query<{ source_line_id: string; q: string }>(
        `SELECT r.source_line_id, sum(r.quantity) AS q FROM stock_document_lines r
           JOIN stock_documents rd ON rd.id = r.document_id
          WHERE rd.source_document_id = $1 AND rd.doc_type = 'return_in' AND rd.status = 'posted'
          GROUP BY r.source_line_id`,
        [rows[0]!.id],
      );
      const rm = new Map(ret.rows.map((x) => [x.source_line_id, num(x.q)]));
      return {
        ...r,
        lines: r.lines.map((l: Record<string, unknown>) => ({
          ...l,
          returned_qty: rm.get(l.id as string) ?? 0,
          returnable_qty: Math.max(0, num(l.quantity) - (rm.get(l.id as string) ?? 0)),
        })),
      };
    });
  }
}
