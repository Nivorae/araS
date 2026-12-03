import { prisma } from "@/lib/prisma";

export class AccountService {
  /**
   * Permanently deletes every row owned by a user. Deleting entries cascades to
   * their loan / insurance / history / recurrence rows (all declared
   * `onDelete: Cascade` against `Entry` in schema.prisma), so only the
   * top-level, directly user-scoped models need explicit deletes here.
   * Wrapped in a transaction so a partial delete can't leave orphaned data.
   *
   * UserIdMigration (the Clerk dev→prod id map) holds the user's email and
   * nothing reads it any more; a deleted account must not leave it behind.
   */
  async deleteAllData(userId: string) {
    await prisma.$transaction([
      prisma.transaction.deleteMany({ where: { userId } }),
      prisma.portfolioItem.deleteMany({ where: { userId } }),
      prisma.entry.deleteMany({ where: { userId } }),
      prisma.userIdMigration.deleteMany({ where: { userId } }),
    ]);
  }
}

export const accountService = new AccountService();
