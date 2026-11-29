import { z } from 'zod';

/** Lidlarni ommaviy o'chirish — sales_leads va sayt lidlari uchun bir xil. */
export const LeadIdsSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });
