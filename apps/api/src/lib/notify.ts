import type { PrismaClient } from '@prisma/client';

export type NotifyKind = 'ACCOUNT' | 'VERIFICATION' | 'RIDE' | 'HOUSING' | 'OFFER' | 'PAYMENT' | 'COMPLAINT' | 'SYSTEM';

/**
 * One notification, written in both languages. Every status change on a
 * request goes through here so the person on the other side is never left
 * guessing what happened (audit 3.1).
 */
export async function notifyUser(
  prisma: PrismaClient,
  userId: string,
  type: NotifyKind,
  ar: [string, string],
  en: [string, string],
  data: Record<string, string> = {},
): Promise<void> {
  await prisma.notification.create({
    data: { userId, type, titleAr: ar[0], titleEn: en[0], bodyAr: ar[1], bodyEn: en[1], data },
  });
}
