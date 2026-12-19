import { Router } from 'express';

import { jwtAuthMiddleware } from '../modules/auth/auth_middleware';
import { AppError } from '../lib/errors';
import { parsePagination, buildPaginatedResponse } from '../lib/pagination';
import { createEnvelope } from '../lib/response-envelope';
import { logger } from '../logger';
import { runInTransaction } from '../lib/transaction';
import {
  exportUserData,
  deleteUserData,
  createPrivacyRequest,
  completePrivacyRequest,
} from '../privacy_service';

import type { AuthenticatedRequest } from '../modules/auth/auth_middleware';
import type { Response, NextFunction } from 'express';

/**
 * Privacy routes — GDPR/CCPA data rights (Issue #1107)
 *
 * All routes require a valid JWT. Users can only operate on their own data.
 *
 * GET  /api/privacy/export   — Download a JSON export of all personal data
 * POST /api/privacy/delete   — Permanently delete all personal data
 * GET  /api/privacy/requests — List past privacy requests
 */
export function createPrivacyRouter(): Router {
  const router = Router();

  // Every privacy route requires authentication
  router.use(jwtAuthMiddleware);

  /**
   * GET /api/privacy/export
   *
   * Collects and returns all PII associated with the authenticated wallet.
   * Response is served as application/json with a content-disposition header
   * so browsers treat it as a file download.
   */
  router.get('/export', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const walletAddress = req.walletAddress!;
    let requestId: string | undefined;

    try {
      const data = await runInTransaction(async () => {
        const req_ = await createPrivacyRequest(walletAddress, 'export');
        requestId = req_.id;

        const exported = await exportUserData(walletAddress);

        await completePrivacyRequest(requestId, 'completed');

        return exported;
      });

      logger.info('Privacy export completed', { walletAddress });
      res.setHeader('Content-Disposition', `attachment; filename="stellar-save-data-export.json"`);
      return res.json(createEnvelope(data));
    } catch (error) {
      if (requestId) await completePrivacyRequest(requestId, 'failed').catch(() => {});
      logger.error('Privacy export failed', { walletAddress, error: String(error) });
      return next(new AppError('PRIVACY_EXPORT_FAILED', 'Failed to export data', 500));
    }
  });

  /**
   * POST /api/privacy/delete
   *
   * Permanently deletes all PII for the authenticated wallet.
   * This action is irreversible. The request itself is retained in PrivacyRequest
   * as an audit trail (legal obligation).
   */
  router.post('/delete', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const walletAddress = req.walletAddress!;
    let requestId: string | undefined;

    try {
      await runInTransaction(async () => {
        const req_ = await createPrivacyRequest(walletAddress, 'deletion');
        requestId = req_.id;

        await deleteUserData(walletAddress);

        await completePrivacyRequest(requestId, 'completed');
      });

      logger.info('Privacy deletion completed', { walletAddress });
      return res.json(createEnvelope({ message: 'All personal data has been permanently deleted.' }));
    } catch (error) {
      if (requestId) await completePrivacyRequest(requestId, 'failed').catch(() => {});
      logger.error('Privacy deletion failed', { walletAddress, error: String(error) });
      return next(new AppError('PRIVACY_DELETE_FAILED', 'Failed to delete data', 500));
    }
  });

  /**
   * GET /api/privacy/requests
   *
   * Returns the history of privacy requests (export/deletion) for the authenticated wallet.
   * Paginated via the shared pagination helpers (Issue #2064).
   */
  router.get('/requests', async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const { page, pageSize, skip, take } = parsePagination(req.query);
      const { prisma } = await import('../prisma_client');
      const where = { walletAddress: req.walletAddress! };

      const [requests, total] = await Promise.all([
        prisma.privacyRequest.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take,
        }),
        prisma.privacyRequest.count({ where }),
      ]);

      return res.json(buildPaginatedResponse(requests, total, page, pageSize));
    } catch (error) {
      logger.error('Error fetching privacy requests', { error: String(error) });
      return next(
        new AppError('PRIVACY_REQUESTS_FETCH_FAILED', 'Failed to fetch privacy requests', 500)
      );
    }
  });

  return router;
}
