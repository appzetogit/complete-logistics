import { Router } from 'express';
import { ApiError } from '../../../../utils/ApiError.js';
import { asyncHandler } from '../../../../utils/asyncHandler.js';
import { hasAdminPermission } from '../../admin/services/adminAccessService.js';
import { authenticate } from '../../middlewares/authMiddleware.js';
import { createRateLimitMiddleware } from '../../middlewares/rateLimitMiddleware.js';
import {
  adminDeleteDriverHireEnquiry,
  adminListDriverHireEnquiries,
  adminUpdateDriverHireStatus,
  submitDriverHireEnquiry,
} from '../controllers/driverHireController.js';

export const driverHireRouter = Router();

// Public form, so limit how often one network can send it
const submitRateLimit = createRateLimitMiddleware({
  scope: 'driver_hire_submit',
  max: 20,
  windowMs: 15 * 60 * 1000,
  mode: 'ip',
  message: 'Too many enquiries from this network. Please try again in a few minutes.',
});

// The enquiries hold personal details: the admin needs the `driver_enquiries.view` permission, not only a login
const requireEnquiryAccess = [
  authenticate(['admin']),
  (req, _res, next) => {
    next(hasAdminPermission(req.auth?.admin, 'driver_enquiries.view')
      ? undefined
      : new ApiError(403, 'You do not have permission to manage driver enquiries'));
  },
];

driverHireRouter.post('/driver-hire/enquiries', submitRateLimit, asyncHandler(submitDriverHireEnquiry));

driverHireRouter.get('/admin/driver-hire/enquiries', requireEnquiryAccess, asyncHandler(adminListDriverHireEnquiries));
driverHireRouter.patch('/admin/driver-hire/enquiries/:id/status', requireEnquiryAccess, asyncHandler(adminUpdateDriverHireStatus));
driverHireRouter.delete('/admin/driver-hire/enquiries/:id', requireEnquiryAccess, asyncHandler(adminDeleteDriverHireEnquiry));
