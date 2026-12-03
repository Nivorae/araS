import { deriveAppleAccountToken } from "@repo/shared";
import { prisma } from "@/lib/prisma";

export class AccountService {
  /**
   * Permanently deletes every row owned by a user. Deleting entries cascades to
   * their loan / insurance / history / recurrence rows (all declared
   * `onDelete: Cascade` against `Entry` in schema.prisma), so only the
   * top-level, directly user-scoped models need explicit deletes here.
   * Wrapped in a transaction so a partial delete can't leave orphaned data.
   *
   * The Subscription row is keyed by the derived Apple account token rather
   * than userId, so it needs its own delete — otherwise it outlives the account
   * and keeps being updated by Apple's renewal notifications.
   */
  async deleteAllData(userId: string) {
    await prisma.$transaction([
      prisma.transaction.deleteMany({ where: { userId } }),
      prisma.portfolioItem.deleteMany({ where: { userId } }),
      prisma.entry.deleteMany({ where: { userId } }),
      prisma.subscription.deleteMany({
        where: { appleAccountToken: deriveAppleAccountToken(userId) },
      }),
    ]);
  }
}

export const accountService = new AccountService();
