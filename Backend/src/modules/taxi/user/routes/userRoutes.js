import { Router } from 'express';
import { asyncHandler } from '../../../../utils/asyncHandler.js';
import { authenticate } from '../../middlewares/authMiddleware.js';
import {
  loginRateLimit,
  otpSendRateLimit,
  otpVerifyRateLimit,
  paymentConfirmRateLimit,
  paymentOrderRateLimit,
} from '../../middlewares/rateLimitMiddleware.js';
import {
  cancelMyBusBooking,
  createBusBookingOrder,
  createRentalAdvancePaymentOrder,
  createPhonePeRentalAdvancePaymentOrder,
  payRentalAdvanceWithWallet,
  createRentalBookingRequest,
  createRentalQuoteRequest,
  createRazorpayWalletTopupOrder,
  createPhonePeWalletTopupOrder,
  handleUserRazorpayWalletTopupCallback,
  getBusSeatLayout,
  getBusRouteSuggestions,
  getMyBusBookingById,
  listMyBusBookings,
  getUserWallet,
  getCurrentUser,
  getUserNotifications,
  deleteUserNotification,
  endMyActiveRentalRide,
  getIntercityPackageCatalog,
  clearAllUserNotifications,
  getMyActiveRentalBooking,
  listPublicServiceLocations,
  listPublicServiceStores,
  listMyRentalBookings,
  loginUser,
  registerUser,
  requestAccountDeletion,
  saveUserFcmToken,
  logoutUser,
  searchBuses,
  signupUser,
  startUserOtpRequest,
  submitMyBusBookingReview,
  topupUserWallet,
  moveRefundWalletToBalance,
  transferUserWalletToDriver,
  transferUserWallet,
  updateMyActiveRentalLocation,
  updateCurrentUser,
  uploadUserProfileImage,
  verifyBusBookingPayment,
  verifyRentalAdvancePayment,
  verifyPhonePeRentalAdvancePayment,
  verifyRazorpayWalletTopup,
  verifyPhonePeWalletTopup,
  verifyUserOtpRequest,
  verifyUserPhoneForOtpLogin,
  getAvailableSubscriptionPlans,
  getMySubscriptions,
  buySubscription,
  createSubscriptionRazorpayOrderRequest,
  verifySubscriptionRazorpayPaymentRequest,
  getSetPrices,
  getZones,
  getMyEmployeeCode,
  attachMyEmployeeCode,
} from '../controllers/userController.js';
import {
  searchPoolingRoutes,
  getPoolingRouteDetails,
  createPoolingBookingOrder,
  verifyPoolingBookingPayment,
  createPoolingBooking,
  getMyPoolingBookings
} from '../controllers/poolingController.js';
import { getAppBootstrap, getAppModules, getGeneralSettingsCategory, getGoodsTypes, getPublicRentalVehicleCatalog, getPublicVehicleTypeCatalog } from '../../admin/controllers/adminController.js';
import { triggerUserSosAlert } from '../../safety/controllers/safetyController.js';
import { getMyReferral, getMyReferralHistory } from '../../referral/controllers/referralController.js';

export const userRouter = Router();

userRouter.get('/bootstrap', asyncHandler(getAppBootstrap));
userRouter.get('/app-modules', asyncHandler(getAppModules));
userRouter.get('/settings/:category', asyncHandler(getGeneralSettingsCategory));
userRouter.get('/intercity-packages', asyncHandler(getIntercityPackageCatalog));
userRouter.get('/goods-types', asyncHandler(getGoodsTypes));
userRouter.get('/vehicle-types', asyncHandler(getPublicVehicleTypeCatalog));
// Home-screen banners (active, newest first) and the map marker icon per vehicle type.
userRouter.get('/banners', asyncHandler(async (_req, res) => {
  const { listPublicBanners } = await import('../../admin/promotions/services/promotionsService.js');
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({ success: true, data: { results: await listPublicBanners() } });
}));
userRouter.get('/vehicle-map-icons', asyncHandler(async (_req, res) => {
  const { listPublicVehicleCatalog } = await import('../../admin/services/adminService.js');
  const catalog = await listPublicVehicleCatalog();
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({
    success: true,
    data: {
      results: (catalog.results || []).map((vehicle) => ({
        vehicleTypeId: String(vehicle.id || vehicle._id),
        name: vehicle.name || '',
        transportType: vehicle.transport_type || 'taxi',
        iconType: vehicle.icon_types || 'car',
        mapIconUrl: vehicle.map_icon || '',
        imageUrl: vehicle.image || '',
      })),
    },
  });
}));
userRouter.get('/set-prices', asyncHandler(getSetPrices));
userRouter.get('/zones', asyncHandler(getZones));
userRouter.get('/rental-vehicles', asyncHandler(getPublicRentalVehicleCatalog));
userRouter.get('/service-locations', asyncHandler(listPublicServiceLocations));
userRouter.get('/service-stores', asyncHandler(listPublicServiceStores));
userRouter.post('/rental-quote-requests', asyncHandler(createRentalQuoteRequest));
userRouter.post('/rental-bookings', authenticate(['user']), asyncHandler(createRentalBookingRequest));
userRouter.get('/rental-bookings', authenticate(['user']), asyncHandler(listMyRentalBookings));
userRouter.get('/rental-bookings/active', authenticate(['user']), asyncHandler(getMyActiveRentalBooking));
userRouter.post('/rental-bookings/:id/end', authenticate(['user']), asyncHandler(endMyActiveRentalRide));
userRouter.post('/rental-bookings/:id/location', authenticate(['user']), asyncHandler(updateMyActiveRentalLocation));
userRouter.post('/register', asyncHandler(registerUser));
userRouter.post('/signup', asyncHandler(signupUser));
userRouter.post('/login', loginRateLimit, asyncHandler(loginUser));
userRouter.post('/profile-image', asyncHandler(uploadUserProfileImage));
userRouter.post('/auth/send-otp', otpSendRateLimit, asyncHandler(startUserOtpRequest));
userRouter.post('/auth/verify-otp', otpVerifyRateLimit, asyncHandler(verifyUserOtpRequest));
userRouter.post('/otp-login', otpVerifyRateLimit, asyncHandler(verifyUserPhoneForOtpLogin));
userRouter.post('/fcm-token', authenticate(['user']), asyncHandler(saveUserFcmToken));
userRouter.post('/logout', authenticate(['user']), asyncHandler(logoutUser));
userRouter.get('/me', authenticate(['user']), asyncHandler(getCurrentUser));
userRouter.get('/referrals/me', authenticate(['user']), asyncHandler(getMyReferral('user')));
userRouter.get('/referrals/history', authenticate(['user']), asyncHandler(getMyReferralHistory('user')));
userRouter.get('/me/employee-code', authenticate(['user']), asyncHandler(getMyEmployeeCode));
userRouter.post('/me/employee-code', authenticate(['user']), asyncHandler(attachMyEmployeeCode));
userRouter.patch('/me', authenticate(['user']), asyncHandler(updateCurrentUser));
userRouter.get('/subscriptions/plans', authenticate(['user']), asyncHandler(getAvailableSubscriptionPlans));
userRouter.get('/subscriptions/me', authenticate(['user']), asyncHandler(getMySubscriptions));
userRouter.post('/subscriptions/purchase', authenticate(['user']), asyncHandler(buySubscription));
userRouter.post('/subscriptions/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createSubscriptionRazorpayOrderRequest));
userRouter.post('/subscriptions/razorpay/verify', authenticate(['user']), paymentConfirmRateLimit, asyncHandler(verifySubscriptionRazorpayPaymentRequest));
userRouter.post('/me/delete-request', authenticate(['user']), asyncHandler(requestAccountDeletion));
userRouter.get('/notifications', authenticate(['user']), asyncHandler(getUserNotifications));
userRouter.delete('/notifications/:id', authenticate(['user']), asyncHandler(deleteUserNotification));
userRouter.delete('/notifications', authenticate(['user']), asyncHandler(clearAllUserNotifications));
userRouter.post('/sos', authenticate(['user']), asyncHandler(triggerUserSosAlert));
userRouter.get('/wallet', authenticate(['user']), asyncHandler(getUserWallet));
userRouter.post('/wallet/topup', authenticate(['user']), asyncHandler(topupUserWallet));
// Refund credits -> spendable balance (all, or { amount }).
userRouter.post('/wallet/refund/move', authenticate(['user']), asyncHandler(moveRefundWalletToBalance));
userRouter.post('/wallet/transfer', authenticate(['user']), asyncHandler(transferUserWallet));
userRouter.post('/wallet/transfer/driver', authenticate(['user']), asyncHandler(transferUserWalletToDriver));
userRouter.post('/wallet/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createRazorpayWalletTopupOrder));
userRouter.post('/wallet/razorpay/verify', authenticate(['user']), asyncHandler(verifyRazorpayWalletTopup));
userRouter.post('/wallet/razorpay/callback', asyncHandler(handleUserRazorpayWalletTopupCallback));
userRouter.get('/wallet/razorpay/callback', asyncHandler(handleUserRazorpayWalletTopupCallback));
userRouter.post('/wallet/phonepe/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createPhonePeWalletTopupOrder));
userRouter.get('/wallet/phonepe/status/:merchantTransactionId', authenticate(['user']), asyncHandler(verifyPhonePeWalletTopup));
userRouter.post('/rental-advance/razorpay/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createRentalAdvancePaymentOrder));
userRouter.post('/rental-advance/razorpay/verify', authenticate(['user']), asyncHandler(verifyRentalAdvancePayment));
userRouter.post('/rental-advance/phonepe/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createPhonePeRentalAdvancePaymentOrder));
userRouter.get('/rental-advance/phonepe/status/:merchantTransactionId', authenticate(['user']), asyncHandler(verifyPhonePeRentalAdvancePayment));
userRouter.post('/rental-advance/wallet', authenticate(['user']), asyncHandler(payRentalAdvanceWithWallet));
userRouter.get('/buses/routes', authenticate(['user']), asyncHandler(getBusRouteSuggestions));
userRouter.get('/buses/search', authenticate(['user']), asyncHandler(searchBuses));
userRouter.get('/buses/:id/seats', authenticate(['user']), asyncHandler(getBusSeatLayout));
userRouter.get('/bus-bookings', authenticate(['user']), asyncHandler(listMyBusBookings));
userRouter.get('/bus-bookings/:id', authenticate(['user']), asyncHandler(getMyBusBookingById));
userRouter.post('/bus-bookings/:id/review', authenticate(['user']), asyncHandler(submitMyBusBookingReview));
userRouter.post('/bus-bookings/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createBusBookingOrder));
userRouter.post('/bus-bookings/verify', authenticate(['user']), paymentOrderRateLimit, asyncHandler(verifyBusBookingPayment));
userRouter.post('/bus-bookings/:id/cancel', authenticate(['user']), asyncHandler(cancelMyBusBooking));

userRouter.get('/pooling/search', authenticate(['user']), asyncHandler(searchPoolingRoutes));
userRouter.get('/pooling/routes/:id', authenticate(['user']), asyncHandler(getPoolingRouteDetails));
userRouter.post('/pooling/bookings/order', authenticate(['user']), paymentOrderRateLimit, asyncHandler(createPoolingBookingOrder));
userRouter.post('/pooling/bookings/verify', authenticate(['user']), paymentOrderRateLimit, asyncHandler(verifyPoolingBookingPayment));
userRouter.post('/pooling/bookings', authenticate(['user']), asyncHandler(createPoolingBooking));
userRouter.get('/pooling/bookings', authenticate(['user']), asyncHandler(getMyPoolingBookings));
