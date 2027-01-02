import { Router } from 'express';
import { ApiError } from '../../../../utils/ApiError.js';
import { asyncHandler } from '../../../../utils/asyncHandler.js';
import { hasAdminPermission } from '../../admin/services/adminAccessService.js';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { createRateLimitMiddleware } from '../../middlewares/rateLimitMiddleware.js';
import {
  adminDeleteFranchiseApplication,
  adminListFranchiseApplications,
  adminUpdateFranchiseStatus,
  submitFranchiseApplication,
} from '../controllers/franchiseController.js';

export const franchiseRouter = Router();

// Public form, so limit how often one network can send it
const submitRateLimit = createRateLimitMiddleware({
  scope: 'franchise_submit',
  max: 20,
  windowMs: 15 * 60 * 1000,
  mode: 'ip',
  message: 'Too many applications from this network. Please try again in a few minutes.',
});

// The applications hold personal details: the admin needs the `franchise.view` permission, not only a login
const requireFranchiseAccess = [
  authenticate(['admin']),
  (req, _res, next) => {
    next(hasAdminPermission(req.auth?.admin, 'franchise.view')
      ? undefined
      : new ApiError(403, 'You do not have permission to manage franchise applications'));
  },
];

franchiseRouter.post('/franchise/applications', submitRateLimit, asyncHandler(submitFranchiseApplication));

franchiseRouter.get('/admin/franchise/applications', requireFranchiseAccess, asyncHandler(adminListFranchiseApplications));
franchiseRouter.patch('/admin/franchise/applications/:id/status', requireFranchiseAccess, asyncHandler(adminUpdateFranchiseStatus));
franchiseRouter.delete('/admin/franchise/applications/:id', requireFranchiseAccess, asyncHandler(adminDeleteFranchiseApplication));
