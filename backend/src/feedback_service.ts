import { config } from './config';
import { runInTransaction } from './db/transaction';

export interface FeedbackInput {
  userId?: string;
  category: 'bug' | 'feature' | 'general' | 'other';
  message: string;
  page?: string;
  userAgent?: string;
}

export class FeedbackService {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- feedback model is pending Prisma migration; not yet in generated client
  constructor(private prisma: any) {}

  async submit(input: FeedbackInput) {
    if (!input.message?.trim()) throw new Error('message is required');
    if (!['bug', 'feature', 'general', 'other'].includes(input.category)) {
      throw new Error('invalid category');
    }
    return runInTransaction(this.prisma, async (tx) => {
      const created = await tx.feedback.create({ data: input });
      if (config.feedback.autoNotify) {
        await tx.feedbackAudit?.create?.({
          data: {
            feedbackId: created.id,
            action: 'created',
            actorId: input.userId ?? null,
          },
        });
      }
      return created;
    });
  }

  async list(filter: { category?: string; status?: string; limit?: number; offset?: number } = {}) {
    const where: Record<string, string> = {};
    if (filter.category) where.category = filter.category;
    if (filter.status) where.status = filter.status;
    const maxLimit = config.feedback.maxListLimit;
    const take = Math.min(filter.limit ?? 50, maxLimit);
    return this.prisma.feedback.findMany({
      where,
      orderBy: [{ votes: 'desc' }, { createdAt: 'desc' }],
      take,
      skip: filter.offset ?? 0,
    });
  }

  async vote(id: string) {
    return runInTransaction(this.prisma, async (tx) => {
      const updated = await tx.feedback.update({
        where: { id },
        data: { votes: { increment: 1 } },
      });
      await tx.feedbackAudit?.create?.({
        data: { feedbackId: id, action: 'voted', actorId: null },
      });
      return updated;
    });
  }

  async respond(id: string, response: string, status?: string) {
    return runInTransaction(this.prisma, async (tx) => {
      const updated = await tx.feedback.update({
        where: { id },
        data: { response, respondedAt: new Date(), ...(status ? { status } : {}) },
      });
      await tx.feedbackAudit?.create?.({
        data: { feedbackId: id, action: 'responded', actorId: null },
      });
      return updated;
    });
  }
}