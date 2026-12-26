import type { PrismaClient } from '@prisma/client';

/**
 * The student's balance, as movements.
 *
 * Money that comes back is not a discount and not a gift: it is money the
 * student already had, and the only honest way to show it is a line that says
 * where it came from. The balance is the sum of the lines (owner, 25 Dec 2026).
 * Amounts are whole piastres, never a float.
 */
export type WalletReason = 'RIDE_CANCEL' | 'ORDER_CANCEL' | 'HOUSING_CANCEL' | 'REFUND' | 'SPEND' | 'TOPUP';

export async function creditWallet(
  prisma: PrismaClient,
  input: {
    userId: string;
    /** Piastres. Positive puts money in. */
    amount: number;
    reason: WalletReason;
    refId?: string | null;
    reference?: string | null;
    noteAr?: string | null;
    noteEn?: string | null;
  },
): Promise<{ credited: number; balance: number }> {
  if (!Number.isFinite(input.amount) || input.amount === 0) return { credited: 0, balance: await walletBalance(prisma, input.userId) };
  await prisma.walletEntry.create({
    data: {
      userId: input.userId,
      amount: Math.round(input.amount),
      reason: input.reason,
      refId: input.refId ?? null,
      reference: input.reference ?? null,
      noteAr: input.noteAr ?? null,
      noteEn: input.noteEn ?? null,
    },
  });
  return { credited: Math.round(input.amount), balance: await walletBalance(prisma, input.userId) };
}

/** The balance in piastres. */
export async function walletBalance(prisma: PrismaClient, userId: string): Promise<number> {
  const sum = await prisma.walletEntry.aggregate({ where: { userId }, _sum: { amount: true } });
  return sum._sum.amount ?? 0;
}
