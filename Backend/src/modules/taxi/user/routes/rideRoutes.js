import { Router } from 'express';
import { asyncHandler } from '../../../../utils/asyncHandler.js';
import { authenticate } from '../../middlewares/authMiddleware.js';
import {
  availableDriversRateLimit,
  availableDriversSummaryRateLimit,
  paymentOrderRateLimit,
  rideCreationRateLimit,
} from '../../middlewares/rateLimitMiddleware.js';
import {
  acceptRideBid,
  createRazorpayRideCompletionOrder,
  cancelRide,
  getRideCancelPreview,
  requestReturnLeg,
  cancelReturnRequest,
  driverCancelRide,
  createRazorpayRideTipOrder,
  createRide,
  getRideBids,
  getRideAppTipSettings,
  getMyActiveRide,
  getMyScheduledRides,
  getRideById,
  listMyRides,
  listAvailableDrivers,
  listAvailableDriversSummary,
  payRideCompletionWithWallet,
  razorpayRidePaymentWebhook,
  submitAcceptSelfie,
  submitRiderRating,
  submitRideReview,
  updateRideBidCeiling,
  updateRideStatus,
  verifyRazorpayRideCompletion,
  verifyRazorpayRideTip,
} from '../controllers/rideController.js';

export const rideRouter = Router();

// Razorpay -> server (no app token): driver QR / payment link and rider checkout payments. Signature checked.
rideRouter.post('/payments/razorpay/webhook', asyncHandler(razorpayRidePaymentWebhook));
rideRouter.post('/', authenticate(['user']), rideCreationRateLimit, asyncHandler(createRide));
rideRouter.get('/', authenticate(['user', 'driver']), asyncHandler(listMyRides));
rideRouter.get('/app-settings/tip', asyncHandler(getRideAppTipSettings));
// Same help-center contact as GET /app-settings/support, next to the tip settings the apps already read.
rideRouter.get('/app-settings/support', asyncHandler(async (_req, res) => {
  const { getSupportSettings } = await import('../../services/appSettingsService.js');
  res.json({ success: true, data: await getSupportSettings() });
}));
rideRouter.get('/available-drivers', availableDriversRateLimit, asyncHandler(listAvailableDrivers));
// All vehicle types in one call (markers, counts, closest ETA). Logged-in riders only.
rideRouter.get('/available-drivers/summary', authenticate(['user']), availableDriversSummaryRateLimit, asyncHandler(listAvailableDriversSummary));
rideRouter.get('/scheduled/me', authenticate(['user']), asyncHandler(getMyScheduledRides));
rideRouter.get('/active/me', authenticate(['user', 'driver']), asyncHandler(getMyActiveRide));
rideRouter.get('/:rideId/cancel-preview', authenticate(['user']), asyncHandler(getRideCancelPreview));
rideRouter.patch('/:rideId/cancel', authenticate(['user']), asyncHandler(cancelRide));
// Round trip: book the on-demand return now ("Pick me up"), or cancel a not-yet-booked return.
rideRouter.post('/:rideId/return/request', authenticate(['user']), asyncHandler(requestReturnLeg));
rideRouter.patch('/:rideId/return/cancel', authenticate(['user']), asyncHandler(cancelReturnRequest));
rideRouter.get('/:rideId/bids', authenticate(['user']), asyncHandler(getRideBids));
rideRouter.patch('/:rideId/bids/ceiling', authenticate(['user']), asyncHandler(updateRideBidCeiling));
rideRouter.post('/:rideId/bids/:bidId/accept', authenticate(['user']), asyncHandler(acceptRideBid));
rideRouter.get('/:rideId', authenticate(['user', 'driver']), asyncHandler(getRideById));
rideRouter.patch('/:rideId/status', authenticate(['driver']), asyncHandler(updateRideStatus));
rideRouter.post('/:rideId/complete-payment/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createRazorpayRideCompletionOrder));
rideRouter.post('/:rideId/complete-payment/razorpay/verify', authenticate(['user']), asyncHandler(verifyRazorpayRideCompletion));
rideRouter.post('/:rideId/complete-payment/wallet', authenticate(['user']), asyncHandler(payRideCompletionWithWallet));
rideRouter.post('/:rideId/tip/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createRazorpayRideTipOrder));
rideRouter.post('/:rideId/tip/razorpay/verify', authenticate(['user']), asyncHandler(verifyRazorpayRideTip));
rideRouter.patch('/:rideId/feedback', authenticate(['user']), asyncHandler(submitRideReview));
rideRouter.patch('/:rideId/accept-selfie', authenticate(['driver']), asyncHandler(submitAcceptSelfie));
rideRouter.post('/:rideId/driver-cancel', authenticate(['driver']), asyncHandler(driverCancelRide));
// The driver rates the rider after the trip (once per ride).
rideRouter.patch('/:rideId/rider-rating', authenticate(['driver']), asyncHandler(submitRiderRating));
