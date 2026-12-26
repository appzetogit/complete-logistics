import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { runRedisCommand } from '../../../infrastructure/redis/redisClient.js';
import { Ride } from '../user/models/Ride.js';
import { User } from '../user/models/User.js';
import { UserWallet } from '../user/models/UserWallet.js';
import { Driver } from '../driver/models/Driver.js';
import { WalletTransaction } from '../driver/models/WalletTransaction.js';
import { applyDriverWalletAdjustment } from '../driver/services/walletService.js';
import { matchDrivers } from './matchingService.js';
import {
  RIDE_LIVE_STATUS,
  RIDE_STATUS,
} from '../constants/index.js';
import { Delivery } from '../user/models/Delivery.js';
import { Vehicle } from '../admin/models/Vehicle.js';
import {
  buildRideCancellation,
  getRideRoom,
  isDriverEligibleForRideVehicle,
  resolveSetPriceForRide,
  RIDE_AUDIENCE,
  serializeRidePaymentState,
  serializeRideRealtime,
  withoutParcelSelfies,
} from './rideService.js';
import { SOCKET_EVENTS } from '../socket/events.js';
import { releaseRideWalletHold, releaseStaleRideWalletHolds } from './rideWalletService.js';
import { getCustomizationSettings, getTransportRideSettings, resolveTransportDispatchConfig } from './transportSettingsService.js';
import { sendPushNotificationToEntities } from './pushNotificationService.js';
import { ApiError } from '../../../utils/ApiError.js';
import { registerDriverCancel, serializeCancelStatus } from '../driver/services/driverCancelService.js';
import {
  GOODS_ADVANCE_PAYMENT_WINDOW_MS,
  forfeitGoodsAdvance,
  getRemainingFare,
  isDispatchBlockedByAdvance,
  previewAdvanceOnRiderCancel,
  refundGoodsAdvance,
  serializeGoodsAdvance,
} from '../user/services/goodsAdvanceService.js';

const activeDispatches = new Map();
let ioInstance = null;
const scheduledDispatchTimers = new Map();
// Reminder push fired this many ms BEFORE a scheduled ride's time, to the driver who pre-accepted it.
// ponytail: fixed 15 min; make it an admin setting in Phase 5 if needed.
const SCHEDULED_REMINDER_LEAD_MS = 15 * 60 * 1000;
const scheduledReminderTimers = new Map();
const dispatchLeaseRefreshTimers = new Map();
const lateDriverNotificationTimestamps = new Map();
const lateDriverNotificationInflight = new Map();
let dispatchRecoveryTimer = null;

const DISPATCH_INSTANCE_ID = `${process.pid}:${crypto.randomUUID()}`;
const DISPATCH_LEASE_TTL_MS = 90_000;
const DISPATCH_LEASE_REFRESH_MS = 30_000;
const DISPATCH_RECOVERY_INTERVAL_MS = 30_000;
// A ride offer nobody can act on after a minute; FCM drops it instead of delivering it late.
const RIDE_REQUEST_PUSH_TTL_MS = 60 * 1000;
const LATE_DRIVER_NOTIFICATION_COOLDOWN_MS = 10_000;

const roundMoney = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
const getDispatchLeaseKey = (rideId) => `dispatch:lease:${String(rideId)}`;

const renewDispatchLease = async (rideId) => {
  const result = await runRedisCommand(
    async (client) => client.eval(
      `
        if redis.call('get', KEYS[1]) == ARGV[1] then
          return redis.call('pexpire', KEYS[1], ARGV[2])
        end
        return 0
      `,
      {
        keys: [getDispatchLeaseKey(rideId)],
        arguments: [DISPATCH_INSTANCE_ID, String(DISPATCH_LEASE_TTL_MS)],
      },
    ),
    { label: `dispatch lease renew ${rideId}` },
  );

  return !result.ok || Number(result.value || 0) === 1;
};

const releaseDispatchLease = async (rideId) => {
  await runRedisCommand(
    async (client) => client.eval(
      `
        if redis.call('get', KEYS[1]) == ARGV[1] then
          return redis.call('del', KEYS[1])
        end
        return 0
      `,
      {
        keys: [getDispatchLeaseKey(rideId)],
        arguments: [DISPATCH_INSTANCE_ID],
      },
    ),
    { label: `dispatch lease release ${rideId}` },
  ).catch(() => null);
};

const stopDispatchLeaseRefresh = (rideId) => {
  const key = String(rideId);
  const timer = dispatchLeaseRefreshTimers.get(key);
  if (!timer) {
    return;
  }

  clearInterval(timer);
  dispatchLeaseRefreshTimers.delete(key);
};

const startDispatchLeaseRefresh = (rideId) => {
  const key = String(rideId);
  if (dispatchLeaseRefreshTimers.has(key)) {
    return;
  }

  const timer = setInterval(() => {
    renewDispatchLease(key)
      .then((stillOwned) => {
        if (!stillOwned) {
          stopDispatchFlow(key, { releaseLease: false });
        }
      })
      .catch(() => {});
  }, DISPATCH_LEASE_REFRESH_MS);

  timer.unref?.();
  dispatchLeaseRefreshTimers.set(key, timer);
};

const ensureDispatchLease = async (rideId) => {
  const result = await runRedisCommand(
    async (client) => {
      const key = getDispatchLeaseKey(rideId);
      const acquired = await client.set(key, DISPATCH_INSTANCE_ID, {
        NX: true,
        PX: DISPATCH_LEASE_TTL_MS,
      });

      if (acquired === 'OK') {
        return { owned: true };
      }

      const currentOwner = await client.get(key);
      if (currentOwner === DISPATCH_INSTANCE_ID) {
        await client.pExpire(key, DISPATCH_LEASE_TTL_MS);
        return { owned: true };
      }

      return {
        owned: false,
        currentOwner: currentOwner || '',
      };
    },
    { label: `dispatch lease acquire ${rideId}` },
  );

  if (!result.ok) {
    return true;
  }

  if (!result.value?.owned) {
    stopDispatchLeaseRefresh(rideId);
    return false;
  }

  startDispatchLeaseRefresh(rideId);
  return true;
};

const ensureUserWallet = async (userId, session = null) => {
  if (!userId) {
    return;
  }

  await UserWallet.updateOne(
    { userId },
    { $setOnInsert: { userId, balance: 0, refundWallet: 0, transactions: [] } },
    { upsert: true, session },
  );
};

const normalizeRideTransportType = (ride) => {
  const serviceType = String(ride?.serviceType || '').trim().toLowerCase();
  const transportType = String(ride?.transport_type || '').trim().toLowerCase();

  if (serviceType === 'parcel') {
    return transportType === 'both' ? 'delivery' : (transportType || 'delivery');
  }

  if (serviceType === 'intercity') {
    return 'intercity';
  }

  if (transportType === 'all' || transportType === 'both' || !transportType) {
    return 'taxi';
  }

  return transportType;
};

const computeCancellationFeeAmount = ({ ride, feeType, feeValue }) => {
  const baseAmount = Math.max(roundMoney(ride?.fare || 0), roundMoney(ride?.baseFare || 0), 0);
  const normalizedValue = Math.max(roundMoney(feeValue || 0), 0);
  const normalizedType = String(feeType || 'percentage').trim().toLowerCase();

  if (normalizedValue <= 0) {
    return 0;
  }

  if (normalizedType === 'fixed') {
    return normalizedValue;
  }

  return Math.min(roundMoney((baseAmount * normalizedValue) / 100), baseAmount);
};

const resolveCancellationPricing = async (ride, session) => {
  // Round-trip return leg: cancellation uses the admin rt_* rules, not the set-price fee.
  // Feeds settleUserCancellationFee, previewUserCancellation and settleDriverCancellationFee.
  if (ride?.legType === 'return') {
    const c = await getCustomizationSettings().catch(() => ({}));
    const feeType = String(c.rt_cancel_fee_type || 'percentage').trim().toLowerCase() === 'flat' ? 'fixed' : 'percentage';
    const isLate = Boolean(ride.driverId); // a driver committed -> late; otherwise early
    let userFee = Number(isLate ? c.rt_return_cancel_fee_late : c.rt_return_cancel_fee_early) || 0;
    const windowMin = Number(c.rt_free_cancel_window_min) || 0;
    if (windowMin > 0 && ride.createdAt && (Date.now() - new Date(ride.createdAt).getTime()) <= windowMin * 60 * 1000) {
      userFee = 0; // inside the free-cancel window
    }
    return {
      user_cancellation_fee: userFee,
      user_cancellation_fee_type: feeType,
      driver_cancellation_fee: Number(c.rt_driver_cancel_fee) || 0,
      driver_cancellation_fee_type: feeType,
      cancellation_fee_goes_to: String(c.rt_cancel_fee_goes_to || 'driver').trim().toLowerCase(),
    };
  }

  if (!ride?.vehicleTypeId) {
    return null;
  }

  return resolveSetPriceForRide({
    serviceLocationId: ride.service_location_id || null,
    transportType: normalizeRideTransportType(ride),
    vehicleTypeId: ride.vehicleTypeId,
  });
};

const matchDispatchDrivers = async ({
  ride,
  radius,
  dispatchVehicleTypeIds,
  driverRadius = null,
}) => {
  // Service-category gate: a delivery (parcel) ride only reaches drivers set to delivery, a taxi
  // ride only those set to taxi. Anything else (intercity/pooling) stays ungated. See
  // buildServiceCategoryGate — drivers with no explicit taxi/delivery marker stay dispatchable.
  const rideTransport = normalizeRideTransportType(ride);
  const serviceCategory = rideTransport === 'delivery' ? 'delivery' : rideTransport === 'taxi' ? 'taxi' : null;

  const sharedOptions = {
    maxDistance: radius,
    driverRadius,
    vehicleTypeId: ride.vehicleTypeId,
    vehicleTypeIds: dispatchVehicleTypeIds,
    serviceCategory,
  };

  let result = await matchDrivers(ride.pickupLocation.coordinates, {
    ...sharedOptions,
    serviceLocationId: ride.service_location_id || null,
  });

  if (!result.drivers.length && ride.service_location_id) {
    result = await matchDrivers(ride.pickupLocation.coordinates, {
      ...sharedOptions,
      serviceLocationId: null,
    });
  }

  return result;
};

// How many eligible drivers are currently in range for a ride. Used to drive the
// rider's "X of Y captains didn't accept" line while a ride sits in the OPEN POOL:
// the alert-wave emit (see dispatchAttempt) sends the count only during active
// waves, so an open-pool-only ride (parked at booking, or seen by a driver who
// came online later) never set totalPoolDrivers and the count stayed hidden.
// Non-fatal: any failure returns 0 so the caller's emit still goes out.
const countEligiblePoolDrivers = async (ride, radius = null) => {
  try {
    if (!ride?.pickupLocation?.coordinates) return 0;
    // Prefer the caller's live wave radius (grows 5->15km across attempts) so the
    // rider's "N captains" count widens with the search; fall back to the flat
    // base radius for non-wave paths (e.g. an open-pool ride with no active wave).
    let effectiveRadius = Number(radius) > 0 ? Number(radius) : 0;
    if (!effectiveRadius) {
      const cfg = await resolveTransportDispatchConfig();
      effectiveRadius = Number(cfg?.maxDistanceMeters) || Number(cfg?.baseDistanceMeters) || 5000;
    }
    const { drivers } = await matchDispatchDrivers({
      ride,
      radius: effectiveRadius,
      dispatchVehicleTypeIds: getDispatchVehicleTypeIds(ride),
    });
    return Array.isArray(drivers) ? drivers.length : 0;
  } catch {
    return 0;
  }
};

const applyUserWalletAdjustment = async ({
  userId,
  amount,
  kind,
  title,
  referenceKey,
  walletField = 'balance',
  provider = 'ride_cancellation',
  session = null,
  requireSufficientFunds = false,
}) => {
  const normalizedAmount = roundMoney(amount);
  const normalizedKind = kind === 'debit' ? 'debit' : 'credit';
  const normalizedField = walletField === 'refundWallet' ? 'refundWallet' : 'balance';
  const normalizedReferenceKey = String(referenceKey || '').trim();

  if (!userId || normalizedAmount <= 0 || !normalizedReferenceKey) {
    return { status: 'skipped', amount: 0 };
  }

  await ensureUserWallet(userId, session);

  const existing = await UserWallet.findOne({
    userId,
    'transactions.referenceKey': normalizedReferenceKey,
  })
    .select('_id')
    .session(session)
    .lean();

  if (existing) {
    return { status: 'existing', amount: normalizedAmount };
  }

  const tx = {
    kind: normalizedKind,
    amount: normalizedAmount,
    title: String(title || '').trim(),
    provider,
    referenceKey: normalizedReferenceKey,
    walletField: normalizedField,
  };

  const updateFilter = { userId };
  if (normalizedKind === 'debit' && requireSufficientFunds) {
    updateFilter[normalizedField] = { $gte: normalizedAmount };
  }

  const updateResult = await UserWallet.updateOne(
    updateFilter,
    {
      $inc: { [normalizedField]: normalizedKind === 'credit' ? normalizedAmount : -normalizedAmount },
      $push: { transactions: { $each: [tx], $slice: -50 } },
    },
    { session },
  );

  if (!updateResult?.modifiedCount) {
    return { status: requireSufficientFunds ? 'insufficient_funds' : 'not_modified', amount: normalizedAmount };
  }

  return { status: 'applied', amount: normalizedAmount };
};

const applyDriverWalletAdjustmentByReference = async ({
  driverId,
  amount,
  rideId = null,
  description,
  referenceKey,
  metadata = {},
  session = null,
}) => {
  const normalizedAmount = roundMoney(amount);
  const normalizedReferenceKey = String(referenceKey || '').trim();

  if (!driverId || !normalizedAmount || !normalizedReferenceKey) {
    return { status: 'skipped', amount: normalizedAmount, walletResult: null };
  }

  const existing = await WalletTransaction.findOne({
    driverId,
    'metadata.referenceKey': normalizedReferenceKey,
  })
    .select('_id')
    .session(session)
    .lean();

  if (existing) {
    return { status: 'existing', amount: normalizedAmount, walletResult: null };
  }

  const walletResult = await applyDriverWalletAdjustment({
    driverId,
    amount: normalizedAmount,
    type: 'adjustment',
    rideId,
    description,
    metadata: {
      ...metadata,
      referenceKey: normalizedReferenceKey,
    },
    session,
  });

  return { status: 'applied', amount: normalizedAmount, walletResult };
};

const settleUserCancellationFee = async (ride, session) => {
  const pricing = await resolveCancellationPricing(ride, session);
  const feeAmount = computeCancellationFeeAmount({
    ride,
    feeType: pricing?.user_cancellation_fee_type,
    feeValue: pricing?.user_cancellation_fee,
  });

  if (feeAmount <= 0) {
    return { feeAmount: 0, userDebitStatus: 'none', driverCreditStatus: 'none', driverWalletResult: null };
  }

  const feeReferenceBase = `ride-cancel:user:${String(ride._id)}`;
  const userDebit = await applyUserWalletAdjustment({
    userId: ride.userId,
    amount: feeAmount,
    kind: 'debit',
    title: `Ride cancellation fee for booking ${String(ride._id).slice(-6)}`,
    referenceKey: `${feeReferenceBase}:user-debit`,
    session,
    requireSufficientFunds: true,
  });

  let driverCredit = { status: 'skipped', walletResult: null };
  const shouldCreditDriver =
    ['applied', 'existing'].includes(userDebit.status) &&
    String(pricing?.cancellation_fee_goes_to || 'admin').trim().toLowerCase() === 'driver' &&
    ride.driverId;

  if (shouldCreditDriver) {
    driverCredit = await applyDriverWalletAdjustmentByReference({
      driverId: ride.driverId,
      amount: feeAmount,
      rideId: ride._id,
      description: `Cancellation fee received for booking ${String(ride._id).slice(-6)}`,
      referenceKey: `${feeReferenceBase}:driver-credit`,
      metadata: {
        source: 'ride_cancellation_fee',
        cancelledBy: 'user',
        counterpartyRole: 'user',
        counterpartyId: String(ride.userId),
      },
      session,
    });
  }

  return {
    feeAmount,
    userDebitStatus: userDebit.status,
    driverCreditStatus: driverCredit.status,
    driverWalletResult: driverCredit.walletResult || null,
  };
};

/**
 * What cancelling this ride now would cost the rider, WITHOUT changing anything. Mirrors
 * settleUserCancellationFee (the set-price cancellation fee) and the goods-advance forfeit rule,
 * so the app's confirmation dialog can show the real numbers.
 */
export const previewUserCancellation = async (ride) => {
  const pricing = await resolveCancellationPricing(ride);
  const fee = computeCancellationFeeAmount({
    ride,
    feeType: pricing?.user_cancellation_fee_type,
    feeValue: pricing?.user_cancellation_fee,
  });
  const advancePaid = ride?.serviceType === 'parcel' && ride?.goodsAdvance?.status === 'paid';
  const advance = await previewAdvanceOnRiderCancel(ride);
  const wallet = fee > 0
    ? await UserWallet.findOne({ userId: ride.userId }).select('balance').lean()
    : null;
  // A wallet ride's hold is given back before the fee is taken, so it counts towards covering the fee.
  const heldForRide = ride?.walletHold?.status === 'held' ? roundMoney(ride.walletHold.amount) : 0;

  return {
    fee,
    feeGoesTo: fee > 0
      ? (String(pricing?.cancellation_fee_goes_to || 'admin').trim().toLowerCase() === 'driver' && ride?.driverId ? 'driver' : 'admin')
      : null,
    // The fee is taken from the rider's wallet; with too little balance the cancel cannot take it.
    walletCoversFee: fee <= 0 ? true : roundMoney(Number(wallet?.balance || 0) + heldForRide) >= fee,
    advanceAmount: advancePaid ? roundMoney(ride.goodsAdvance.amount) : 0,
    advanceKeptAmount: advance.keptAmount,
    advanceRefundAmount: advance.refundAmount,
    advanceRefundDestination: advance.refundDestination,
    advanceCancelKeepPercent: advance.keepPercent,
    // Old flags for old app builds; a rider cancel now keeps part and refunds part, so both can be true.
    advanceForfeited: advance.keptAmount > 0,
    advanceRefundable: advance.refundAmount > 0,
  };
};

const settleDriverCancellationFee = async (ride, session) => {
  const pricing = await resolveCancellationPricing(ride, session);
  const feeAmount = computeCancellationFeeAmount({
    ride,
    feeType: pricing?.driver_cancellation_fee_type,
    feeValue: pricing?.driver_cancellation_fee,
  });

  if (feeAmount <= 0 || !ride?.driverId) {
    return { feeAmount: 0, driverDebitStatus: 'none', userCreditStatus: 'none', driverWalletResult: null };
  }

  const feeReferenceBase = `ride-cancel:driver:${String(ride._id)}`;
  const driverDebit = await applyDriverWalletAdjustmentByReference({
    driverId: ride.driverId,
    amount: -feeAmount,
    rideId: ride._id,
    description: `Scheduled ride cancellation fee for booking ${String(ride._id).slice(-6)}`,
    referenceKey: `${feeReferenceBase}:driver-debit`,
    metadata: {
      source: 'ride_cancellation_fee',
      cancelledBy: 'driver',
      counterpartyRole: 'user',
      counterpartyId: String(ride.userId),
    },
    session,
  });

  let userCredit = { status: 'skipped' };
  if (['applied', 'existing'].includes(driverDebit.status) && ride.userId) {
    // Where the rider's compensation goes: the spendable wallet (default) or the refund wallet (admin setting).
    const transportSettings = await getTransportRideSettings().catch(() => ({}));
    const compensationTo = String(transportSettings.driver_cancel_compensation_to || 'wallet').trim().toLowerCase();
    userCredit = await applyUserWalletAdjustment({
      userId: ride.userId,
      amount: feeAmount,
      kind: 'credit',
      title: `Driver cancellation compensation for booking ${String(ride._id).slice(-6)}`,
      referenceKey: `${feeReferenceBase}:user-credit`,
      walletField: compensationTo === 'refund_wallet' ? 'refundWallet' : 'balance',
      provider: 'ride_cancellation_refund',
      session,
    });
  }

  return {
    feeAmount,
    driverDebitStatus: driverDebit.status,
    userCreditStatus: userCredit.status,
    driverWalletResult: driverDebit.walletResult || null,
  };
};

// Goods advance: refunded in full when the booking falls through for a reason that is
// not the rider's (no driver, driver cancel, admin cancel); when the rider cancels a
// share of the fare is kept and the rest refunded. Both are idempotent and never throw
// into the cancel flow.
const refundGoodsAdvanceForRide = async (rideId, reason) => {
  try {
    const result = await refundGoodsAdvance({ rideId, reason });

    if (result.refunded) {
      const ride = await Ride.findById(rideId).select('userId').lean();
      if (ride) {
        emitToRoom(getUserRoom(ride.userId), 'goodsAdvance:refunded', {
          rideId: String(rideId),
          amount: result.amount,
          destination: result.destination,
          reason,
        });
      }
    }

    return result;
  } catch (error) {
    console.error('Goods advance refund failed', String(rideId), error?.message || error);
    return { refunded: false, destination: '', amount: 0, failed: true };
  }
};

// The rider cancelled a goods booking whose advance is paid: keep the cancellation share of the fare,
// refund the rest (and tell the rider app about the refunded part).
export const settleGoodsAdvanceOnRiderCancel = async (ride, { allowDriverCredit = true } = {}) => {
  const notSettled = {
    forfeited: false,
    status: '',
    amount: 0,
    keptAmount: 0,
    refundedAmount: 0,
    refundDestination: '',
    creditedToDriver: false,
  };

  if (ride?.serviceType !== 'parcel' || ride?.goodsAdvance?.status !== 'paid') {
    return notSettled;
  }

  try {
    let creditDriver = false;
    if (allowDriverCredit) {
      const pricing = await resolveCancellationPricing(ride);
      creditDriver =
        String(pricing?.cancellation_fee_goes_to || 'admin').trim().toLowerCase() === 'driver' &&
        Boolean(ride.driverId);
    }

    const outcome = await forfeitGoodsAdvance({ rideId: ride._id, creditDriver });

    if (outcome.refundedAmount > 0) {
      emitToRoom(getUserRoom(ride.userId), 'goodsAdvance:refunded', {
        rideId: String(ride._id),
        amount: outcome.refundedAmount,
        keptAmount: outcome.keptAmount,
        destination: outcome.refundDestination,
        reason: 'cancelled_by_rider',
      });
    }

    return outcome;
  } catch (error) {
    console.error('Goods advance settlement on rider cancel failed', String(ride._id), error?.message || error);
    return { ...notSettled, failed: true };
  }
};

export const getUserRoom = (userId) => `user:${userId}`;
export const getDriverRoom = (driverId) => `driver:${driverId}`;

/**
 * `ride:state` to each participant in their own view: the rider's has the OTP but no earnings, the driver's has
 * the earnings but no OTP. (One payload to the shared ride room leaked each side's fields to the other.)
 * Returns the rider's view.
 */
export const emitRideStateToParticipants = (ride) => {
  const userView = serializeRideRealtime(ride, { audience: RIDE_AUDIENCE.USER });
  const userId = ride?.userId?._id || ride?.userId;
  const driverId = ride?.driverId?._id || ride?.driverId;
  if (userId) {
    emitToRoom(getUserRoom(userId), SOCKET_EVENTS.RIDE_STATE, userView);
  }
  if (driverId) {
    emitToRoom(getDriverRoom(driverId), SOCKET_EVENTS.RIDE_STATE, serializeRideRealtime(ride, { audience: RIDE_AUDIENCE.DRIVER }));
  }
  return userView;
};
export const getAdminRoom = () => 'admin:broadcast';

export const setSocketServer = (io) => {
  ioInstance = io;
};

export const getSocketServer = () => ioInstance;

export const joinRideRoom = (socket, rideId) => {
  socket.join(getRideRoom(rideId));
};

export const addSocketSubscriptions = (socket, { role, entityId }) => {
  if (role === 'admin') {
    socket.join(getAdminRoom());
    return;
  }

  if (role === 'user') {
    socket.join(getUserRoom(entityId));
    return;
  }

  if (role === 'driver') {
    socket.join(getDriverRoom(entityId));
  }
};

const getDispatchVehicleTypeIds = (ride) => {
  const ids = [
    ...(Array.isArray(ride.dispatchVehicleTypeIds) ? ride.dispatchVehicleTypeIds : []),
    ride.vehicleTypeId,
  ];

  return [...new Set(ids.map((id) => String(id || '').trim()).filter(Boolean))];
};

const normalizeDispatchDriverIds = (value) => [...new Set(
  (Array.isArray(value) ? value : [value])
    .map((id) => String(id || '').trim())
    .filter(Boolean),
)];

const getPersistedDispatchTracking = (ride = {}) => ({
  notifiedDriverIds: normalizeDispatchDriverIds(ride?.dispatchTracking?.notifiedDriverIds),
  rejectedDriverIds: normalizeDispatchDriverIds(ride?.dispatchTracking?.rejectedDriverIds),
});

const hydrateDispatchStateFromRide = (ride) => {
  if (!ride?._id) {
    return getDispatchState('');
  }

  const persistedTracking = getPersistedDispatchTracking(ride);
  const currentState = getDispatchState(ride._id);
  const nextNotifiedDriverIds = normalizeDispatchDriverIds([
    ...persistedTracking.notifiedDriverIds,
    ...currentState.notifiedDriverIds,
  ]);
  const nextRejectedDriverIds = normalizeDispatchDriverIds([
    ...persistedTracking.rejectedDriverIds,
    ...currentState.rejectedDriverIds,
  ]);

  if (
    nextNotifiedDriverIds.length !== currentState.notifiedDriverIds.length ||
    nextRejectedDriverIds.length !== currentState.rejectedDriverIds.length
  ) {
    return saveDispatchState(ride._id, {
      notifiedDriverIds: nextNotifiedDriverIds,
      rejectedDriverIds: nextRejectedDriverIds,
    });
  }

  return currentState;
};

const persistDispatchTrackingProgress = async ({
  rideId,
  notifiedDriverIds = [],
  rejectedDriverIds = [],
  reset = false,
} = {}) => {
  if (!rideId) {
    return;
  }

  const safeNotifiedDriverIds = normalizeDispatchDriverIds(notifiedDriverIds);
  const safeRejectedDriverIds = normalizeDispatchDriverIds(rejectedDriverIds);
  const update = reset
    ? {
        $set: {
          'dispatchTracking.notifiedDriverIds': [],
          'dispatchTracking.rejectedDriverIds': [],
          'dispatchTracking.lastDispatchAttemptAt': null,
        },
      }
    : {
        $set: {
          'dispatchTracking.lastDispatchAttemptAt': new Date(),
        },
      };

  if (!reset && safeNotifiedDriverIds.length) {
    update.$addToSet = {
      ...(update.$addToSet || {}),
      'dispatchTracking.notifiedDriverIds': { $each: safeNotifiedDriverIds },
    };
  }

  if (!reset && safeRejectedDriverIds.length) {
    update.$addToSet = {
      ...(update.$addToSet || {}),
      'dispatchTracking.rejectedDriverIds': { $each: safeRejectedDriverIds },
    };
  }

  await Ride.updateOne({ _id: rideId }, update);
};

const emitToSocket = (socketId, event, payload) => {
  if (ioInstance && socketId) {
    ioInstance.to(socketId).emit(event, payload);
  }
};

const emitToRoom = (room, event, payload) => {
  if (ioInstance) {
    ioInstance.to(room).emit(event, payload);
  }
};

export const notifyUserAccountDeleted = (userId) => {
  if (!userId) return;
  emitToRoom(getUserRoom(userId), 'account:deleted', {
    reason: 'delete_request_approved',
  });
};

export const emitToDriver = (driverId, event, payload) => {
  if (driverId) {
    emitToRoom(getDriverRoom(driverId), event, payload);
  }
};

export const emitToAdmins = (event, payload) => {
  emitToRoom(getAdminRoom(), event, payload);
};

const clearDispatchTimer = (rideId) => {
  const state = activeDispatches.get(String(rideId));

  if (state?.timer) {
    clearTimeout(state.timer);
  }
};

const clearScheduledDispatchTimer = (rideId, { keepReminder = false } = {}) => {
  const key = String(rideId);
  const timer = scheduledDispatchTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    scheduledDispatchTimers.delete(key);
  }
  if (!keepReminder) {
    const reminderTimer = scheduledReminderTimers.get(key);
    if (reminderTimer) {
      clearTimeout(reminderTimer);
      scheduledReminderTimers.delete(key);
    }
  }
};

export const stopDispatchFlow = (rideId, { releaseLease = true, keepReminder = false } = {}) => {
  clearDispatchTimer(rideId);
  clearScheduledDispatchTimer(rideId, { keepReminder });
  stopDispatchLeaseRefresh(rideId);
  activeDispatches.delete(String(rideId));

  if (releaseLease) {
    releaseDispatchLease(rideId).catch(() => null);
  }
};

export const restartRideDispatchWithLatestFare = async (rideId) => {
  if (!rideId) {
    return;
  }

  const state = getDispatchState(rideId);
  closeDriverRequestWindow(rideId, [
    ...state.driverIds,
    ...state.notifiedDriverIds,
    ...state.rejectedDriverIds,
  ]);
  stopDispatchFlow(rideId, { releaseLease: false });
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  const ride = await Ride.findById(rideId).populate('userId', 'name phone countryCode rating ratingCount');
  if (!ride || ride.status !== RIDE_STATUS.SEARCHING || ride.liveStatus !== RIDE_LIVE_STATUS.SEARCHING) {
    return;
  }

  await startDispatchFlow(ride);
};

const getDispatchState = (rideId) => {
  const rideKey = String(rideId);
  const state = activeDispatches.get(rideKey) || {};

  return {
    radiusIndex: Number.isInteger(state.radiusIndex) ? state.radiusIndex : 0,
    timer: state.timer || null,
    driverIds: Array.isArray(state.driverIds) ? state.driverIds : [],
    notifiedDriverIds: Array.isArray(state.notifiedDriverIds) ? state.notifiedDriverIds : [],
    rejectedDriverIds: Array.isArray(state.rejectedDriverIds) ? state.rejectedDriverIds : [],
    errorRetries: Number.isInteger(state.errorRetries) ? state.errorRetries : 0,
  };
};

const saveDispatchState = (rideId, nextState = {}) => {
  const rideKey = String(rideId);
  const currentState = getDispatchState(rideKey);

  activeDispatches.set(rideKey, {
    ...currentState,
    ...nextState,
  });

  return activeDispatches.get(rideKey);
};

const hasLocalDispatchFlow = (rideId) => {
  const key = String(rideId);
  return activeDispatches.has(key) ||
    scheduledDispatchTimers.has(key) ||
    dispatchLeaseRefreshTimers.has(key);
};

// Every driver who was offered this ride: the in-memory dispatch state plus the list saved on the ride
// (the memory is empty after a restart or on another process). Read before the tracking is reset.
const offeredDriverIdsFor = (ride, dispatchState) => normalizeDispatchDriverIds([
  ...(dispatchState?.notifiedDriverIds || []),
  ...(ride?.dispatchTracking?.notifiedDriverIds || []),
]);

/**
 * A ride offer is no longer available to these drivers: tell their open sockets (`rideRequestClosed`) AND
 * send a silent data-only push (`type: ride_request_closed`), so a killed or backgrounded driver app closes
 * its full-screen ride card and stops ringing. The push uses the offer's collapse key, so it replaces a
 * pending offer push that has not been delivered yet. `skipPushFor` (e.g. the driver who accepted) still
 * gets the socket event but no push.
 */
const closeOfferForDrivers = (rideId, driverIds = [], payload = {}, { skipPushFor = [] } = {}) => {
  const safeRideId = String(rideId);
  const safeDriverIds = [...new Set((Array.isArray(driverIds) ? driverIds : [driverIds])
    .map((id) => String(id?._id || id || ''))
    .filter(Boolean))];

  for (const driverId of safeDriverIds) {
    emitToDriver(driverId, 'rideRequestClosed', { rideId: safeRideId, ...payload });
  }

  const skip = new Set((Array.isArray(skipPushFor) ? skipPushFor : [skipPushFor]).map((id) => String(id || '')));
  const pushDriverIds = safeDriverIds.filter((id) => !skip.has(id));
  if (!pushDriverIds.length) {
    return;
  }

  sendPushNotificationToEntities({
    driverIds: pushDriverIds,
    title: '',
    body: '',
    dataOnly: true,
    silent: true,
    collapseKey: `ride_${safeRideId}`,
    ttlMs: RIDE_REQUEST_PUSH_TTL_MS,
    data: {
      type: 'ride_request_closed',
      rideId: safeRideId,
      reason: String(payload.reason || ''),
    },
  }).catch((error) => {
    console.error('Failed to send ride_request_closed push', safeRideId, error?.message || error);
  });
};

const closeDriverRequestWindow = (rideId, driverIds = []) => {
  closeOfferForDrivers(rideId, driverIds, { reason: 'search-window-expired' });
};

const pushCoordinate = (point, index) => {
  const value = Number(point?.coordinates?.[index]);
  return Number.isFinite(value) ? String(value) : '';
};

const buildRideRequestPushDetails = ({ ride, bookedVehicle, requestExpiresAt, dispatchConfig }) => {
  const meters = Number(ride.estimatedDistanceMeters);
  return {
    tripMode: ride.tripMode || 'one_way',
    pickupAddress: ride.pickupAddress || '',
    dropAddress: ride.dropAddress || '',
    pickupLat: pushCoordinate(ride.pickupLocation, 1),
    pickupLng: pushCoordinate(ride.pickupLocation, 0),
    dropLat: pushCoordinate(ride.dropLocation, 1),
    dropLng: pushCoordinate(ride.dropLocation, 0),
    fare: Number.isFinite(Number(ride.fare)) && ride.fare !== null && ride.fare !== undefined ? String(ride.fare) : '',
    paymentMethod: ride.paymentMethod || '',
    distanceKm: Number.isFinite(meters) && meters > 0 ? (meters / 1000).toFixed(1) : '',
    vehicleTypeName: bookedVehicle?.name || '',
    acceptanceDeadlineAt: requestExpiresAt || '',
    acceptTimeoutSeconds: dispatchConfig?.retryWindowSeconds ? String(dispatchConfig.retryWindowSeconds) : '',
  };
};

const buildRideRequestPayload = ({
  ride,
  bookedVehicle = null,
  zone = null,
  effectiveRadius = 0,
  dispatchVehicleTypeIds = [],
  dispatchConfig,
  attemptIndex = 0,
  requestExpiresAt,
}) => ({
  rideId: String(ride._id),
  type: ride.serviceType || 'ride',
  serviceType: ride.serviceType || 'ride',
  // Round-trip flag so the driver's request card can show the return-leg badge
  // BEFORE accepting (the driver app already renders it off `tripMode`).
  tripMode: ride.tripMode || 'one_way',
  userId: String(ride.userId),
  user: {
    id: ride.userId?._id ? String(ride.userId._id) : String(ride.userId || ''),
    name: ride.userId?.name || 'Customer',
    phone: ride.userId?.phone || '',
    countryCode: ride.userId?.countryCode || '',
    rating: Number(ride.userId?.rating || 0),
    ratingCount: Number(ride.userId?.ratingCount || 0),
  },
  pickupLocation: ride.pickupLocation,
  pickupAddress: ride.pickupAddress || '',
  dropLocation: ride.dropLocation,
  dropAddress: ride.dropAddress || '',
  scheduledAt: ride.scheduledAt || null,
  estimatedDistanceMeters: ride.estimatedDistanceMeters || 0,
  estimatedDurationMinutes: ride.estimatedDurationMinutes || 0,
  vehicleTypeId: ride.vehicleTypeId ? String(ride.vehicleTypeId) : null,
  vehicleTypeName: bookedVehicle?.name || '',
  vehicleCapacityLabel:
    bookedVehicle?.capacity_label ||
    (Number(bookedVehicle?.load_capacity_ton || 0) > 0 ? `${bookedVehicle.load_capacity_ton} Ton` : ''),
  vehicleTypeIds: dispatchVehicleTypeIds,
  vehicleIconType: ride.vehicleIconType,
  vehicleIconUrl: ride.vehicleIconUrl || '',
  fare: ride.fare,
  baseFare: Number(ride.baseFare || ride.fare || 0),
  bookingMode: ride.bookingMode || 'normal',
  pricingNegotiationMode: ride.pricingNegotiationMode || 'none',
  biddingStatus: ride.biddingStatus || 'none',
  bidding: ride.pricingNegotiationMode === 'driver_bid'
    ? {
        enabled: true,
        baseFare: Number(ride.baseFare || ride.fare || 0),
        bidFloorFare: Number(ride.bidFloorFare ?? ride.baseFare ?? ride.fare ?? 0),
        userMaxBidFare: Number(ride.userMaxBidFare || ride.fare || 0),
        bidCeilingMaxFare: Number(ride.bidCeilingMaxFare || ride.userMaxBidFare || ride.fare || 0),
        bidStepAmount: Number(ride.bidStepAmount || 10),
      }
    : {
        enabled: false,
      },
  fareIncreaseWaitMinutes: Number(ride.fareIncreaseWaitMinutes || 0),
  nextFareIncreaseAt: ride.nextFareIncreaseAt || null,
  paymentMethod: ride.paymentMethod,
  goodsAdvance: serializeGoodsAdvance(ride),
  remainingFare: getRemainingFare(ride),
  parcel: ride.parcel || null,
  intercity: ride.intercity || null,
  radius: effectiveRadius,
  attempt: attemptIndex + 1,
  maxAttempts: dispatchConfig.maxAttempts,
  acceptRejectDurationSeconds: dispatchConfig.retryWindowSeconds,
  expiresInSeconds: dispatchConfig.retryWindowSeconds,
  requestExpiresAt,
  zoneId: zone?._id ? String(zone._id) : null,
});

const emitRideRequestToDrivers = async ({
  ride,
  targetDrivers = [],
  zone = null,
  effectiveRadius = 0,
  dispatchVehicleTypeIds = [],
  dispatchConfig,
  attemptIndex = 0,
}) => {
  if (!ride || !targetDrivers.length) {
    return;
  }

  // The tier the rider booked, by name. Without it the offer only carries an
  // opaque vehicleTypeId, so a driver deciding whether to accept a goods job
  // cannot see whether it was booked as a Small Truck or a Heavy Truck.
  const bookedVehicle = ride.vehicleTypeId
    ? await Vehicle.findById(ride.vehicleTypeId)
        .select('name capacity_label load_capacity_ton')
        .lean()
    : null;

  const requestExpiresAt = new Date(Date.now() + dispatchConfig.retryDelayMs).toISOString();

  for (const driver of targetDrivers) {
    emitToDriver(driver._id, 'rideRequest', buildRideRequestPayload({
      ride,
      bookedVehicle,
      zone,
      effectiveRadius,
      dispatchVehicleTypeIds,
      dispatchConfig,
      attemptIndex,
      requestExpiresAt,
    }));
  }

  // Admin switch: '0' sends the ride request with a normal notification block again (a safe fallback if a
  // driver app build cannot show the alert itself from a data-only message).
  const transportSettings = await getTransportRideSettings().catch(() => ({}));
  const dataOnlyRidePush = !['0', 'false', 'off', 'no'].includes(
    String(transportSettings.ride_request_push_data_only ?? '1').trim().toLowerCase(),
  );

  // Data-only on Android: the driver app's background handler shows ONE full-screen ride alert on its
  // ride_requests channel. A notification block would add a second, plain tray alert that wins on tap.
  sendPushNotificationToEntities({
    driverIds: targetDrivers.map((driver) => String(driver._id)),
    title: ride.serviceType === 'parcel' ? 'New delivery request' : 'New ride request',
    body: ride.pickupAddress
      ? `Pickup: ${ride.pickupAddress}`
      : 'A new booking is waiting for your response.',
    dataOnly: dataOnlyRidePush,
    collapseKey: `ride_${String(ride._id)}`,
    ttlMs: RIDE_REQUEST_PUSH_TTL_MS,
    // The driver app's native "New ride" card reads these straight from the push (no API call, no token),
    // so it carries what the card shows. Every value becomes a string; missing ones are "".
    data: {
      type: 'ride_request',
      rideId: String(ride._id),
      serviceType: ride.serviceType || 'ride',
      userId: String(ride.userId?._id || ride.userId || ''),
      ...buildRideRequestPushDetails({ ride, bookedVehicle, requestExpiresAt, dispatchConfig }),
    },
  }).catch((error) => {
    console.error('Failed to send driver ride-request push notification', error);
  });
};

/**
 * Searching rides this driver was already offered (and has not rejected), in the
 * same shape as the `rideRequest` socket event. Used by GET /drivers/ride-offers
 * and re-sent when the driver's socket (re)connects, so a request emitted while
 * their socket was down is not lost.
 */
export const getOpenRideOffersForDriver = async (driverId) => {
  const safeDriverId = String(driverId || '');
  if (!safeDriverId) {
    return [];
  }

  const rides = await Ride.find({
    status: RIDE_STATUS.SEARCHING,
    'dispatchTracking.notifiedDriverIds': safeDriverId,
    'dispatchTracking.rejectedDriverIds': { $ne: safeDriverId },
    'goodsAdvance.status': { $ne: 'pending' },
    $or: [{ driverId: null }, { driverId: { $exists: false } }],
  })
    .sort({ createdAt: -1 })
    .limit(10)
    .populate('userId', 'name phone countryCode rating ratingCount');

  if (!rides.length) {
    return [];
  }

  const dispatchConfig = await resolveTransportDispatchConfig();

  // In one-by-one mode only the driver whose turn it is has an open window; the ones the
  // dispatch already moved past were told `rideRequestClosed` and must not see it again.
  const openRides = dispatchConfig.dispatchType !== 'one_by_one' ? rides : rides.filter((ride) => {
    const turnDriverIds = getDispatchState(ride._id).driverIds;
    if (turnDriverIds.length) {
      return turnDriverIds.includes(safeDriverId);
    }
    // This worker holds no live state for the ride: fall back to what was persisted.
    const notified = normalizeDispatchDriverIds(ride.dispatchTracking?.notifiedDriverIds);
    const lastAttemptAt = ride.dispatchTracking?.lastDispatchAttemptAt
      ? new Date(ride.dispatchTracking.lastDispatchAttemptAt).getTime()
      : 0;
    return notified[notified.length - 1] === safeDriverId
      && Date.now() - lastAttemptAt <= dispatchConfig.retryDelayMs;
  });

  if (!openRides.length) {
    return [];
  }

  const requestExpiresAt = new Date(Date.now() + dispatchConfig.retryDelayMs).toISOString();
  const vehicleIds = [...new Set(openRides.map((ride) => String(ride.vehicleTypeId || '')).filter(Boolean))];
  const vehicles = vehicleIds.length
    ? await Vehicle.find({ _id: { $in: vehicleIds } }).select('name capacity_label load_capacity_ton').lean()
    : [];
  const vehicleById = new Map(vehicles.map((vehicle) => [String(vehicle._id), vehicle]));

  return openRides.map((ride) => buildRideRequestPayload({
    ride,
    bookedVehicle: vehicleById.get(String(ride.vehicleTypeId || '')) || null,
    effectiveRadius: 0,
    dispatchVehicleTypeIds: getDispatchVehicleTypeIds(ride),
    dispatchConfig,
    attemptIndex: getDispatchState(ride._id).radiusIndex,
    requestExpiresAt,
  }));
};

/**
 * Open ride pool list for a driver: every unassigned live ride parked in the pool that this
 * driver's vehicle can take and whose window has not expired. Unlike ride-offers this ignores
 * notifiedDriverIds — any eligible driver sees it (client requirement: "koi bhi driver"). The
 * accept call reuses acceptRideAssignment, whose SEARCHING + driverId:null guard stays authoritative.
 */
export const getOpenPoolRidesForDriver = async (driverId) => {
  const safeDriverId = String(driverId || '');
  if (!safeDriverId) {
    return [];
  }

  const driver = await Driver.findById(safeDriverId)
    .select('vehicleTypeId vehicleType vehicleIconType serviceCategories isOnline isOnRide wallet');
  if (!driver || !driver.isOnline || driver.isOnRide || driver.wallet?.isBlocked) {
    return [];
  }

  const rides = await Ride.find({
    isOpenPool: true,
    status: RIDE_STATUS.SEARCHING,
    openPoolExpiresAt: { $gt: new Date() },
    'goodsAdvance.status': { $ne: 'pending' },
    // A driver who rejected the pool ride should not keep seeing it in the list.
    'dispatchTracking.rejectedDriverIds': { $ne: safeDriverId },
    $or: [{ driverId: null }, { driverId: { $exists: false } }],
  })
    .sort({ openPoolExpiresAt: 1 })
    .limit(50)
    .populate('userId', 'name phone countryCode rating ratingCount');

  const eligible = rides.filter((ride) => isDriverEligibleForRideVehicle(driver, ride));
  if (!eligible.length) {
    return [];
  }

  const dispatchConfig = await resolveTransportDispatchConfig();
  const vehicleIds = [...new Set(eligible.map((ride) => String(ride.vehicleTypeId || '')).filter(Boolean))];
  const vehicles = vehicleIds.length
    ? await Vehicle.find({ _id: { $in: vehicleIds } }).select('name capacity_label load_capacity_ton').lean()
    : [];
  const vehicleById = new Map(vehicles.map((vehicle) => [String(vehicle._id), vehicle]));

  return eligible.map((ride) => buildRideRequestPayload({
    ride,
    bookedVehicle: vehicleById.get(String(ride.vehicleTypeId || '')) || null,
    effectiveRadius: 0,
    dispatchVehicleTypeIds: getDispatchVehicleTypeIds(ride),
    dispatchConfig,
    attemptIndex: 0,
    // The pool window end — lets the driver app show "expires in mm:ss".
    requestExpiresAt: ride.openPoolExpiresAt ? new Date(ride.openPoolExpiresAt).toISOString() : null,
  }));
};

export const emitOpenRideOffersToDriver = async (driverId) => {
  const offers = await getOpenRideOffersForDriver(driverId);
  for (const offer of offers) {
    emitToDriver(driverId, 'rideRequest', offer);
  }
  return offers.length;
};

export const markDriverRejectedFromDispatch = async (rideId, driverId) => {
  if (!rideId || !driverId) {
    return;
  }

  const state = getDispatchState(rideId);
  const rejectedDriverIds = [...new Set([...state.rejectedDriverIds, String(driverId)])];

  saveDispatchState(rideId, { rejectedDriverIds });
  await persistDispatchTrackingProgress({ rideId, rejectedDriverIds: [String(driverId)] });

  // Live-tick the rider's "X of Y captains didn't accept" counter on each rejection — broadcast
  // waves can be seconds apart, so without this the count would look frozen between waves.
  // Carry totalPoolDrivers too so the count shows for open-pool rides (where no alert-wave
  // emit ever set it): a reject from the Available Rides pool now reveals the "X of Y" line.
  const ride = await Ride.findById(rideId)
    .select('userId status serviceType transport_type pickupLocation vehicleTypeId dispatchVehicleTypeIds service_location_id dispatchTracking')
    .lean();
  if (ride?.userId) {
    // Count at the CURRENT wave radius (grows 5->15km), not the flat base — else this
    // per-reject tick would snap the "X of Y" count back to the 5km number between waves.
    const dispatchConfig = await resolveTransportDispatchConfig();
    const radius = getAttemptRadiusMeters(
      dispatchConfig.baseDistanceMeters || dispatchConfig.maxDistanceMeters,
      state.radiusIndex,
    );
    const totalPoolDrivers = await countEligiblePoolDrivers(ride, radius);
    emitToRoom(getUserRoom(ride.userId), 'rideSearchUpdate', {
      rideId: String(rideId),
      status: ride.status,
      rejectedDrivers: rejectedDriverIds.length,
      totalNotifiedDrivers: (ride.dispatchTracking?.notifiedDriverIds || []).length,
      totalPoolDrivers,
    });
  }
};

// Open ride pool (admin toggle: transport_ride.open_pool_enabled). Instead of cancelling an
// unmatched ride, park it: keep it SEARCHING + unassigned so any eligible driver can accept it
// from their "Available Rides" list until openPoolExpiresAt. Immediate non-bidding rides only.
// Returns true if the ride was moved (caller then skips the cancel path).
// Park a ride in the open "Available Rides" pool. Called at booking (closeOffers:false — the alert
// waves keep running in parallel) and as the wave-end fallback. Idempotent: `isOpenPool:{$ne:true}`
// means a ride already pooled (e.g. entered at booking) is not re-stamped, so its ride-live window
// is never reset. durationMs lets the caller pass the clamped ride-live window; else settings.
const moveRideToOpenPool = async (rideId, settings, { durationMs = null, closeOffers = true } = {}) => {
  const durationMin = Number(settings?.open_pool_duration_minutes) > 0
    ? Number(settings.open_pool_duration_minutes)
    : 30;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (durationMs ?? durationMin * 60_000));

  const ride = await Ride.findOneAndUpdate(
    {
      _id: rideId,
      status: RIDE_STATUS.SEARCHING,
      driverId: null,
      scheduledAt: null,
      bookingMode: { $ne: 'bidding' },
      isOpenPool: { $ne: true },
    },
    {
      isOpenPool: true,
      openPoolEnteredAt: now,
      openPoolExpiresAt: expiresAt,
    },
    { returnDocument: 'after' },
  );

  if (!ride) {
    return false;
  }

  if (closeOffers) {
    const dispatchState = getDispatchState(rideId);
    // Stop offering to the drivers already notified; the ride stays discoverable in the pool.
    closeOfferForDrivers(ride._id, offeredDriverIdsFor(ride, dispatchState), { reason: 'open-pool' });
  }

  // Keep the rider in "searching" — do NOT send rideCancelled (that happens only at expiry).
  // Include the captain counts so the "X of Y captains" line works while the ride is pooled
  // (the alert-wave emit fires only during active waves; a pooled ride had no count source).
  const tracking = ride.dispatchTracking || {};
  // Count at the wave radius the ride reached (radiusIndex), so a pooled ride's count
  // agrees with the live reject ticks; just-pooled at booking (index 0) => base radius.
  const dispatchConfig = await resolveTransportDispatchConfig();
  const poolRadius = getAttemptRadiusMeters(
    dispatchConfig.baseDistanceMeters || dispatchConfig.maxDistanceMeters,
    getDispatchState(ride._id).radiusIndex,
  );
  const totalPoolDrivers = await countEligiblePoolDrivers(ride, poolRadius);
  emitToRoom(getUserRoom(ride.userId), 'rideSearchUpdate', {
    rideId: String(ride._id),
    status: ride.status,
    openPool: true,
    openPoolExpiresAt: expiresAt.toISOString(),
    totalPoolDrivers,
    totalNotifiedDrivers: (tracking.notifiedDriverIds || []).length,
    rejectedDrivers: (tracking.rejectedDriverIds || []).length,
  });

  return true;
};

const closeRideAsUnmatched = async (rideId) => {
  // Open pool on: the ride stays live in the Available Rides list (it was parked at booking, running
  // in parallel with the alert waves). Never cancel here — expireOpenPoolRides cancels it at the
  // ride-live window end. moveRideToOpenPool is idempotent, so this only parks a ride not yet pooled.
  const settings = await getTransportRideSettings().catch(() => ({}));
  if (String(settings?.open_pool_enabled) === '1') {
    await moveRideToOpenPool(rideId, settings).catch(() => null);
    return;
  }

  const dispatchState = getDispatchState(rideId);
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, status: RIDE_STATUS.SEARCHING },
    {
      status: RIDE_STATUS.CANCELLED,
      liveStatus: RIDE_LIVE_STATUS.CANCELLED,
      biddingStatus: 'expired',
      cancellation: buildRideCancellation({ by: 'system', code: 'no_driver_found', reason: 'No driver accepted the request' }),
    },
    { returnDocument: 'after' },
  );

  if (!ride) {
    return;
  }
  await releaseRideWalletHold({ rideId: ride._id, reason: 'no driver found' }).catch(() => null);

  if (ride.deliveryId) {
    await Delivery.findByIdAndUpdate(ride.deliveryId, {
      status: ride.status,
      liveStatus: ride.liveStatus,
    });
  }

  await User.findByIdAndUpdate(ride.userId, { currentRideId: null });
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);
  await refundGoodsAdvanceForRide(ride._id, 'no_driver_found');

  emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason: 'No drivers accepted the ride request',
  });

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'unmatched',
  });

  closeOfferForDrivers(ride._id, offeredDriverIdsFor(ride, dispatchState), { reason: 'unmatched' });

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });
};

export const cancelRideByAdmin = async (rideId, { reason = '' } = {}) => {
  stopDispatchFlow(rideId, { releaseLease: false });

  const ride = await Ride.findById(rideId);

  if (!ride) {
    stopDispatchFlow(rideId);
    return null;
  }

  ride.status = RIDE_STATUS.CANCELLED;
  ride.liveStatus = RIDE_LIVE_STATUS.CANCELLED;
  if (ride.bookingMode === 'bidding') {
    ride.biddingStatus = 'cancelled';
  }
  if (!ride.cancellation?.by) {
    ride.cancellation = buildRideCancellation({ by: 'admin', code: 'cancelled_by_admin', reason: reason || 'Cancelled by admin' });
  }
  await ride.save();
  await releaseRideWalletHold({ rideId: ride._id, reason: 'cancelled by admin' }).catch(() => null);

  if (ride.deliveryId) {
    await Delivery.findByIdAndUpdate(ride.deliveryId, {
      driverId: ride.driverId || null,
      status: ride.status,
      liveStatus: ride.liveStatus,
    });
  }

  await Promise.all([
    User.findByIdAndUpdate(ride.userId, { currentRideId: null }),
    ride.driverId ? Driver.findByIdAndUpdate(ride.driverId, { isOnRide: false }) : Promise.resolve(),
  ]);
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  await refundGoodsAdvanceForRide(ride._id, 'cancelled_by_admin');

  emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason: 'Ride was deleted by admin',
  });

  // The assigned driver and every driver still holding the offer (a ride deleted while searching).
  const offeredDriverIds = (ride.dispatchTracking?.notifiedDriverIds || []).map(String);
  closeOfferForDrivers(ride._id, [...(ride.driverId ? [String(ride.driverId)] : []), ...offeredDriverIds], {
    reason: 'deleted-by-admin',
  });

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'deleted-by-admin',
  });

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });

  stopDispatchFlow(rideId);
  return ride;
};

/**
 * A new booking replaced this ride (already marked cancelled by the caller).
 * Stops its dispatch, closes the offer on every driver's screen and, when no
 * driver had taken it yet, refunds a paid goods advance: the rider did not
 * really cancel, so the advance must not be forfeited.
 * Returns { refunded } - when false and a driver was assigned the caller keeps the forfeit rule.
 */
export const releaseReplacedRide = async (ride) => {
  const rideId = String(ride._id);
  await releaseRideWalletHold({ rideId, reason: 'replaced by a new booking' }).catch(() => null);
  const dispatchState = getDispatchState(rideId);
  const notifiedDriverIds = [...new Set([
    ...dispatchState.notifiedDriverIds,
    ...normalizeDispatchDriverIds(ride.dispatchTracking?.notifiedDriverIds),
  ])];

  stopDispatchFlow(rideId);
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  closeOfferForDrivers(rideId, [...notifiedDriverIds, ...(ride.driverId ? [String(ride.driverId)] : [])], {
    reason: 'user-replaced-booking',
    message: 'The rider made a new booking.',
  });
  emitToRoom(getRideRoom(rideId), 'rideRequestClosed', { rideId, reason: 'user-replaced-booking' });

  if (ride.driverId || ride.serviceType !== 'parcel' || ride.goodsAdvance?.status !== 'paid') {
    return { refunded: false };
  }

  const result = await refundGoodsAdvanceForRide(rideId, 'replaced_by_new_booking');
  return { refunded: Boolean(result.refunded) };
};

// Overlapping cancels of one ride collide on the ride document and the server aborts the loser's transaction with
// a transient error. Everything in the transaction is rolled back, so retrying is safe: the retry re-reads the
// ride, finds it already cancelled and returns it, so the cancel (fee, refund) still happens exactly once.
const CANCEL_TRANSACTION_ATTEMPTS = 4;
const isTransientTransactionError = (error) =>
  Boolean(error?.hasErrorLabel?.('TransientTransactionError')) || error?.code === 112;

// A round-trip return leg was cancelled: mark it on the parent (so app/admin see it) and tell the rider.
const syncParentReturnStatusOnLegCancel = async (ride) => {
  if (ride?.legType !== 'return' || !ride?.parentRideId) return;
  try {
    await Ride.updateOne({ _id: ride.parentRideId }, { $set: { returnStatus: 'cancelled' } });
    emitToRoom(getUserRoom(ride.userId), 'roundTrip:returnCancelled', {
      parentRideId: String(ride.parentRideId),
      returnRideId: String(ride._id),
    });
  } catch (error) {
    console.error('Failed to sync parent returnStatus on leg cancel', String(ride._id), error?.message || error);
  }
};

export const cancelRideByUser = async ({ rideId, userId, reason = '' }) => {
  const dispatchState = getDispatchState(rideId);
  stopDispatchFlow(rideId, { releaseLease: false });
  const session = await mongoose.startSession();
  let ride = null;
  let cancellationSettlement = null;

  try {
    for (let attempt = 1; ; attempt += 1) {
      ride = null;
      cancellationSettlement = null;

      try {
        session.startTransaction();

        ride = await Ride.findOne({ _id: rideId, userId }).session(session);

        if (!ride) {
          await session.abortTransaction();
          stopDispatchFlow(rideId);
          return null;
        }

        if (ride.status === RIDE_STATUS.COMPLETED || ride.liveStatus === RIDE_LIVE_STATUS.COMPLETED) {
          throw new Error('Completed rides cannot be cancelled');
        }

        if (ride.status === RIDE_STATUS.CANCELLED || ride.liveStatus === RIDE_LIVE_STATUS.CANCELLED) {
          await session.commitTransaction();
          stopDispatchFlow(rideId);
          return ride;
        }

        // Wallet ride: give the hold back first (same transaction); a cancellation fee is then charged from the
        // balance exactly as for any other ride.
        await releaseRideWalletHold({ rideId: ride._id, reason: 'you cancelled', session });
        cancellationSettlement = await settleUserCancellationFee(ride, session);

        ride.status = RIDE_STATUS.CANCELLED;
        ride.liveStatus = RIDE_LIVE_STATUS.CANCELLED;
        if (ride.bookingMode === 'bidding') {
          ride.biddingStatus = 'cancelled';
        }
        const userFeeCharged = ['applied', 'existing'].includes(cancellationSettlement?.userDebitStatus);
        ride.cancellation = buildRideCancellation({
          by: 'user',
          code: 'cancelled_by_user',
          reason: reason || 'Cancelled by rider',
          // The fee decided for this cancel; feeCharged is false when the wallet could not cover it.
          fee: cancellationSettlement?.feeAmount || 0,
          feeCharged: userFeeCharged,
          // 'driver' only when the driver's wallet really received it; otherwise the platform kept it.
          feeGoesTo: ['applied', 'existing'].includes(cancellationSettlement?.driverCreditStatus) ? 'driver' : 'admin',
        });
        await ride.save({ session });

        if (ride.deliveryId) {
          await Delivery.findByIdAndUpdate(ride.deliveryId, {
            driverId: ride.driverId || null,
            status: ride.status,
            liveStatus: ride.liveStatus,
          }, { session });
        }

        await Promise.all([
          User.findByIdAndUpdate(ride.userId, { currentRideId: null }, { session }),
          ride.driverId ? Driver.findByIdAndUpdate(ride.driverId, { isOnRide: false }, { session }) : Promise.resolve(),
        ]);

        await session.commitTransaction();
        break;
      } catch (error) {
        await session.abortTransaction().catch(() => null);
        if (isTransientTransactionError(error) && attempt < CANCEL_TRANSACTION_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, attempt * 20 + Math.floor(Math.random() * 30)));
          continue;
        }
        stopDispatchFlow(rideId);
        throw error;
      }
    }
  } finally {
    session.endSession();
  }
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);
  await syncParentReturnStatusOnLegCancel(ride);
  // Rider cancelled: part of the goods advance is kept, the rest refunded.
  const advanceOutcome = await settleGoodsAdvanceOnRiderCancel(ride);
  if (advanceOutcome.status) {
    // settled by this request; otherwise the response reads what is stored on the ride
    ride.$locals.advance = {
      status: advanceOutcome.status,
      refunded: Number(advanceOutcome.refundedAmount || 0) > 0,
      keptAmount: advanceOutcome.keptAmount || 0,
      refundedAmount: advanceOutcome.refundedAmount || 0,
      refundDestination: advanceOutcome.refundDestination || '',
    };
  }

  emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason: 'You cancelled the ride',
  });

  closeOfferForDrivers(ride._id, [...(ride.driverId ? [ride.driverId] : []), ...offeredDriverIdsFor(ride, dispatchState)], {
    reason: 'user-cancelled',
    message: 'User cancelled the ride.',
  });

  emitToRoom(getRideRoom(ride._id), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason: 'User cancelled the ride',
  });

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'user-cancelled',
    message: 'User cancelled the ride.',
  });

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });

  if (cancellationSettlement?.driverWalletResult?.transaction) {
    emitToDriver(ride.driverId, 'driver:wallet:updated', {
      wallet: cancellationSettlement.driverWalletResult.wallet,
      transaction: cancellationSettlement.driverWalletResult.transaction,
      notification: {
        id: `ride-cancel-credit-${String(ride._id)}`,
        title: 'Cancellation fee received',
        body: `Rs ${Number(cancellationSettlement.feeAmount || 0).toFixed(2)} credited for rider cancellation.`,
        sentAt: new Date().toISOString(),
      },
    });
  }

  stopDispatchFlow(rideId);
  return ride;
};

export const cancelScheduledRideByDriver = async ({ rideId, driverId }) => {
  const dispatchState = getDispatchState(rideId);
  stopDispatchFlow(rideId, { releaseLease: false });
  const session = await mongoose.startSession();
  let ride = null;
  let cancellationSettlement = null;

  try {
    session.startTransaction();

    ride = await Ride.findOne({ _id: rideId, driverId }).session(session);

    if (!ride) {
      await session.abortTransaction();
      stopDispatchFlow(rideId);
      return null;
    }

    const scheduledAt = ride?.scheduledAt ? new Date(ride.scheduledAt) : null;
    const isScheduledRide = scheduledAt && Number.isFinite(scheduledAt.getTime()) && scheduledAt.getTime() > Date.now();

    if (!isScheduledRide) {
      throw new Error('Only upcoming scheduled rides can be cancelled by the driver');
    }

    if (ride.status === RIDE_STATUS.COMPLETED || ride.liveStatus === RIDE_LIVE_STATUS.COMPLETED) {
      throw new Error('Completed rides cannot be cancelled');
    }

    if (ride.status === RIDE_STATUS.CANCELLED || ride.liveStatus === RIDE_LIVE_STATUS.CANCELLED) {
      await session.commitTransaction();
      stopDispatchFlow(rideId);
      return ride;
    }

    cancellationSettlement = await settleDriverCancellationFee(ride, session);

    ride.status = RIDE_STATUS.CANCELLED;
    ride.liveStatus = RIDE_LIVE_STATUS.CANCELLED;
    if (ride.bookingMode === 'bidding') {
      ride.biddingStatus = 'cancelled';
    }
    ride.cancellation = buildRideCancellation({
      by: 'driver',
      code: 'cancelled_by_driver',
      reason: 'Driver cancelled the scheduled ride',
      // The rider pays nothing when the driver cancels; the driver's own fee is recorded separately.
      fee: 0,
      driverFee: cancellationSettlement?.feeAmount || 0,
    });
    await ride.save({ session });
    await releaseRideWalletHold({ rideId: ride._id, reason: 'the driver cancelled', session });

    if (ride.deliveryId) {
      await Delivery.findByIdAndUpdate(ride.deliveryId, {
        driverId: ride.driverId || null,
        status: ride.status,
        liveStatus: ride.liveStatus,
      }, { session });
    }

    await Promise.all([
      User.findByIdAndUpdate(ride.userId, { currentRideId: null }, { session }),
      ride.driverId ? Driver.findByIdAndUpdate(ride.driverId, { isOnRide: false }, { session }) : Promise.resolve(),
    ]);

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    stopDispatchFlow(rideId);
    throw error;
  } finally {
    session.endSession();
  }
  await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);

  await syncParentReturnStatusOnLegCancel(ride);
  const advanceRefund = await refundGoodsAdvanceForRide(ride._id, 'cancelled_by_driver');
  ride.$locals.advance = {
    status: advanceRefund.refunded ? 'refunded' : (ride.goodsAdvance?.status || 'none'),
    refunded: advanceRefund.refunded,
  };

  const cancelReason = 'Your scheduled ride was cancelled by the driver.';

  emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    reason: cancelReason,
  });

  emitToRoom(getRideRoom(ride._id), 'rideRequestClosed', {
    rideId: String(ride._id),
    reason: 'driver-cancelled',
    message: cancelReason,
  });

  if (ride.driverId) {
    closeOfferForDrivers(ride._id, [ride.driverId], { reason: 'driver-cancelled', message: 'Scheduled ride cancelled.' });
  }

  closeOfferForDrivers(
    ride._id,
    offeredDriverIdsFor(ride, dispatchState).filter((id) => String(id) !== String(ride.driverId || '')),
    { reason: 'driver-cancelled', message: cancelReason },
  );

  emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
  });

  if (cancellationSettlement?.driverWalletResult?.transaction) {
    emitToDriver(ride.driverId, 'driver:wallet:updated', {
      wallet: cancellationSettlement.driverWalletResult.wallet,
      transaction: cancellationSettlement.driverWalletResult.transaction,
      notification: {
        id: `ride-cancel-debit-${String(ride._id)}`,
        title: 'Cancellation fee charged',
        body: `Rs ${Number(cancellationSettlement.feeAmount || 0).toFixed(2)} deducted for scheduled ride cancellation.`,
        sentAt: new Date().toISOString(),
      },
    });
  }

  sendPushNotificationToEntities({
    userIds: [String(ride.userId)],
    title: 'Scheduled ride cancelled',
    body: cancelReason,
    data: {
      type: 'ride_cancelled_by_driver',
      rideId: String(ride._id),
      serviceType: ride.serviceType || 'ride',
    },
  }).catch((error) => {
    console.error('Failed to send user scheduled-ride cancellation push notification', error);
  });

  stopDispatchFlow(rideId);
  return ride;
};

/**
 * A driver cancels a ride they already accepted (before it starts).
 *
 * - Normal rides go back to "searching" and are offered to other drivers; the
 *   cancelling driver is excluded and taken out of the ride room.
 * - Bidding rides cannot be re-opened (the fare came from the accepted bid), so
 *   they are cancelled outright.
 * - Either way it counts toward the driver's daily cancel limit; reaching the
 *   limit forces them offline and blocks them until the next IST day.
 * - A paid goods advance stays held while the booking continues and is
 *   refunded if it is cancelled or ends with no driver.
 */
export const cancelActiveRideByDriver = async ({ rideId, driverId, reason = '' }) => {
  const now = new Date();
  const cleanReason = String(reason || '').trim().slice(0, 300);
  const existing = await Ride.findOne({ _id: rideId, driverId });

  if (!existing) {
    throw new ApiError(404, 'Ride not found for this driver');
  }

  if (existing.scheduledAt && new Date(existing.scheduledAt).getTime() > now.getTime()) {
    throw new ApiError(400, 'Upcoming scheduled rides are cancelled from the scheduled rides screen');
  }

  if (
    existing.status !== RIDE_STATUS.ACCEPTED ||
    ![RIDE_LIVE_STATUS.ACCEPTED, RIDE_LIVE_STATUS.ARRIVING].includes(existing.liveStatus)
  ) {
    throw new ApiError(409, 'This ride can no longer be cancelled by the driver');
  }

  const reopen = existing.bookingMode !== 'bidding';
  const cancellationEntry = {
    driverId,
    reason: cleanReason,
    liveStatusAtCancel: existing.liveStatus,
    acceptSelfieUrl: existing.acceptSelfie?.imageUrl || '',
    cancelledAt: now,
  };

  const update = reopen
    ? {
        $set: {
          driverId: null,
          status: RIDE_STATUS.SEARCHING,
          liveStatus: RIDE_LIVE_STATUS.SEARCHING,
          acceptedAt: null,
          arrivedAt: null,
          // A return leg's preferred (onward) driver just bailed: don't re-offer it to them.
          preferredDriverId: null,
        },
        $unset: { acceptSelfie: 1 },
        $push: { driverCancellations: cancellationEntry },
      }
    : {
        $set: {
          status: RIDE_STATUS.CANCELLED,
          liveStatus: RIDE_LIVE_STATUS.CANCELLED,
          biddingStatus: 'cancelled',
          cancellation: buildRideCancellation({ by: 'driver', code: 'cancelled_by_driver', reason: cleanReason || 'Driver cancelled the ride' }),
        },
        $push: { driverCancellations: cancellationEntry },
      };

  // Compare-and-set: two cancels (or a cancel racing a start) cannot both win.
  const ride = await Ride.findOneAndUpdate(
    {
      _id: rideId,
      driverId,
      status: RIDE_STATUS.ACCEPTED,
      liveStatus: { $in: [RIDE_LIVE_STATUS.ACCEPTED, RIDE_LIVE_STATUS.ARRIVING] },
    },
    update,
    { returnDocument: 'after' },
  );

  if (!ride) {
    throw new ApiError(409, 'This ride can no longer be cancelled by the driver');
  }
  if (!reopen) {
    await releaseRideWalletHold({ rideId: ride._id, reason: 'the driver cancelled' }).catch(() => null);
  }

  await Driver.updateOne({ _id: driverId }, { isOnRide: false });
  const cancelStatus = await registerDriverCancel({ driverId, now });

  if (ride.deliveryId) {
    await Delivery.findByIdAndUpdate(ride.deliveryId, {
      driverId: reopen ? null : ride.driverId,
      status: ride.status,
      liveStatus: ride.liveStatus,
      acceptedAt: reopen ? null : ride.acceptedAt,
    }).catch(() => null);
  }

  // The old driver must stop receiving this ride's live updates.
  try {
    ioInstance?.in(getDriverRoom(driverId)).socketsLeave(getRideRoom(ride._id));
  } catch (error) {
    console.error('Failed to remove cancelling driver from ride room', error?.message || error);
  }

  closeOfferForDrivers(ride._id, [driverId], { reason: 'driver-cancelled', message: 'You cancelled this ride.' });

  if (cancelStatus.blocked) {
    emitToDriver(driverId, 'driver:blocked', {
      reason: 'daily_cancel_limit',
      ...serializeCancelStatus(cancelStatus),
    });
  }

  let advanceRefunded = false;

  if (reopen) {
    await persistDispatchTrackingProgress({ rideId, reset: true }).catch(() => null);
    await Ride.updateOne(
      { _id: rideId },
      { $addToSet: { 'dispatchTracking.rejectedDriverIds': String(driverId) } },
    ).catch(() => null);

    emitToRoom(getUserRoom(ride.userId), 'rideDriverCancelled', {
      rideId: String(ride._id),
      room: getRideRoom(ride._id),
      reason: 'driver_cancelled',
      message: 'Your driver cancelled. We are finding you another driver.',
    });
    emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
      rideId: String(ride._id),
      status: ride.status,
      liveStatus: ride.liveStatus,
    });

    try {
      const fresh = await Ride.findById(ride._id).populate('userId', 'name phone countryCode rating ratingCount');
      await startDispatchFlow(fresh, { forceRestart: true });
    } catch (error) {
      console.error('Re-dispatch after driver cancel failed', String(ride._id), error?.message || error);
    }
  } else {
    stopDispatchFlow(ride._id);
    await User.findByIdAndUpdate(ride.userId, { currentRideId: null });
    const refund = await refundGoodsAdvanceForRide(ride._id, 'cancelled_by_driver');
    advanceRefunded = refund.refunded;

    emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
      rideId: String(ride._id),
      room: getRideRoom(ride._id),
      reason: 'Your driver cancelled the ride.',
    });
    emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
      rideId: String(ride._id),
      status: ride.status,
      liveStatus: ride.liveStatus,
    });
  }

  sendPushNotificationToEntities({
    userIds: [String(ride.userId)],
    title: reopen ? 'Driver cancelled' : 'Ride cancelled',
    body: reopen
      ? 'Your driver cancelled. We are finding you another driver.'
      : 'Your driver cancelled the ride.',
    data: {
      type: 'ride_cancelled_by_driver',
      rideId: String(ride._id),
      serviceType: ride.serviceType || 'ride',
    },
  }).catch((error) => {
    console.error('Failed to send driver-cancel push notification', error);
  });

  return { ride, redispatched: reopen, advanceRefunded, cancelStatus };
};

const DISPATCH_ERROR_MAX_RETRIES = 3;
const DISPATCH_ERROR_RETRY_DELAY_MS = Number(process.env.DISPATCH_ERROR_RETRY_DELAY_MS) || 5000;

const scheduleNextAttempt = (rideId, nextAttemptIndex, retryDelayMs, extraState = {}) => {
  const timer = setTimeout(() => {
    dispatchAttempt(rideId, nextAttemptIndex).catch((error) => {
      console.error('Dispatch retry failed', error);
    });
  }, retryDelayMs);

  saveDispatchState(rideId, { timer, errorRetries: 0, ...extraState });
};

const getAttemptRadiusMeters = (baseDistanceMeters, attemptIndex) => {
  const safeBaseDistance = Math.max(1000, Number(baseDistanceMeters) || 0);
  const growthMultiplier = Math.min(1 + (Math.max(0, attemptIndex) * 0.5), 3);

  return Math.round(safeBaseDistance * growthMultiplier);
};

const dispatchAttempt = async (rideId, attemptIndex = 0) => {
  const ownsDispatch = await ensureDispatchLease(rideId);
  if (!ownsDispatch) {
    stopDispatchFlow(rideId, { releaseLease: false });
    return;
  }

  const ride = await Ride.findById(rideId).populate('userId', 'name phone countryCode rating ratingCount');

  if (!ride || ride.status !== RIDE_STATUS.SEARCHING) {
    stopDispatchFlow(rideId);
    return;
  }

  // Goods booking whose advance is not paid yet: never offer it to drivers.
  if (isDispatchBlockedByAdvance(ride)) {
    stopDispatchFlow(rideId);
    return;
  }

  try {
    const dispatchState = hydrateDispatchStateFromRide(ride);
    const dispatchConfig = await resolveTransportDispatchConfig();
    const radius = getAttemptRadiusMeters(
      dispatchConfig.baseDistanceMeters || dispatchConfig.maxDistanceMeters,
      attemptIndex,
    );
    const dispatchVehicleTypeIds = getDispatchVehicleTypeIds(ride);

    // Round-trip return — same-driver-first: on the first attempt, offer the leg to the onward
    // driver alone (if online, free and eligible). If they do not take it, the next attempt falls
    // through to the normal pool below. Guarded by preferredDriverId, so other rides are untouched.
    const preferredDriverId = ride.preferredDriverId ? String(ride.preferredDriverId) : '';
    if (attemptIndex === 0 && preferredDriverId && !new Set(dispatchState.notifiedDriverIds).has(preferredDriverId)) {
      const preferred = await Driver.findById(preferredDriverId)
        .select('vehicleTypeId vehicleType vehicleIconType serviceCategories isOnline isOnRide wallet');
      if (preferred && preferred.isOnline && !preferred.isOnRide && !preferred.wallet?.isBlocked
        && isDriverEligibleForRideVehicle(preferred, ride)) {
        saveDispatchState(rideId, {
          radiusIndex: attemptIndex,
          driverIds: [preferredDriverId],
          notifiedDriverIds: [...dispatchState.notifiedDriverIds, preferredDriverId],
          timer: null,
        });
        await emitRideRequestToDrivers({
          ride,
          targetDrivers: [{ _id: preferred._id }],
          effectiveRadius: 0,
          dispatchVehicleTypeIds,
          dispatchConfig,
          attemptIndex,
        });
        await persistDispatchTrackingProgress({ rideId, notifiedDriverIds: [preferredDriverId] }).catch(() => null);
        // Give the onward driver this window; the next attempt opens it to the pool.
        scheduleNextAttempt(rideId, attemptIndex + 1, dispatchConfig.retryDelayMs);
        return;
      }
    }

    if (dispatchConfig.dispatchType === 'one_by_one' && attemptIndex > 0 && dispatchState.driverIds.length) {
      closeDriverRequestWindow(rideId, dispatchState.driverIds);
    }

    const { zone, drivers, searchRadiusMeters } = await matchDispatchDrivers({
      ride,
      radius,
      dispatchVehicleTypeIds,
      driverRadius: dispatchConfig.driverRadius,
    });
    const effectiveRadius = Number.isFinite(searchRadiusMeters) && searchRadiusMeters > 0
      ? searchRadiusMeters
      : radius;

    const rejectedDriverIds = new Set(dispatchState.rejectedDriverIds);
    const notifiedDriverIds = new Set(dispatchState.notifiedDriverIds);
    const availableDrivers = drivers.filter((driver) => {
      const driverId = String(driver._id);
      return !rejectedDriverIds.has(driverId) && !notifiedDriverIds.has(driverId);
    });
    const targetDrivers = dispatchConfig.dispatchType === 'broadcast'
      ? availableDrivers
      : availableDrivers.slice(0, 1);
    const nextNotifiedDriverIds = [
      ...dispatchState.notifiedDriverIds,
      ...targetDrivers.map((driver) => String(driver._id)),
    ];

    saveDispatchState(rideId, {
      radiusIndex: attemptIndex,
      driverIds: targetDrivers.map((driver) => String(driver._id)),
      notifiedDriverIds: nextNotifiedDriverIds,
      timer: null,
    });

    await emitRideRequestToDrivers({
      ride,
      targetDrivers,
      zone,
      effectiveRadius,
      dispatchVehicleTypeIds,
      dispatchConfig,
      attemptIndex,
    });
    await persistDispatchTrackingProgress({
      rideId,
      notifiedDriverIds: targetDrivers.map((driver) => String(driver._id)),
    }).catch(() => null);

    emitToRoom(getUserRoom(ride.userId), 'rideSearchUpdate', {
      rideId: String(ride._id),
      status: ride.status,
      radius: effectiveRadius,
      dispatchType: dispatchConfig.dispatchType,
      attempt: attemptIndex + 1,
      maxAttempts: dispatchConfig.maxAttempts,
      matchedDrivers: targetDrivers.length,
      totalNotifiedDrivers: nextNotifiedDriverIds.length,
      totalPoolDrivers: drivers.length,
      rejectedDrivers: dispatchState.rejectedDriverIds.length,
    });

    if (attemptIndex >= dispatchConfig.maxAttempts - 1) {
      // Final attempt waits one more cycle before the ride is closed as unmatched.
      const timer = setTimeout(() => {
        closeRideAsUnmatched(rideId)
          .catch((error) => console.error('Failed to mark ride unmatched', error))
          .finally(() => stopDispatchFlow(rideId));
      }, dispatchConfig.retryDelayMs);

        saveDispatchState(rideId, {
          radiusIndex: attemptIndex,
          driverIds: targetDrivers.map((driver) => String(driver._id)),
          notifiedDriverIds: nextNotifiedDriverIds,
          timer,
        });

      return;
    }

    scheduleNextAttempt(rideId, attemptIndex + 1, dispatchConfig.retryDelayMs);
  } catch (error) {
    console.error('Dispatch attempt failed', String(rideId), `attempt ${attemptIndex + 1}`, error?.message || error);
    const failures = Number(getDispatchState(rideId).errorRetries || 0);
    if (failures < DISPATCH_ERROR_MAX_RETRIES) {
      // Transient (DB blip, missing index, ...): try this same attempt again
      // instead of cancelling the rider's booking (and refunding their advance).
      scheduleNextAttempt(rideId, attemptIndex, DISPATCH_ERROR_RETRY_DELAY_MS, { errorRetries: failures + 1 });
      return;
    }
    await closeRideAsUnmatched(rideId);
    stopDispatchFlow(rideId);
    throw error;
  }
};

// Scheduled-ride reminder: ~15 min before the scheduled time, nudge the driver who pre-accepted it
// (and the rider). If nobody has accepted yet there is nothing to remind — the just-in-time dispatch
// at the scheduled time offers it to the pool. Covers both a scheduled onward pickup and a scheduled return.
const sendScheduledLegReminder = async (rideId) => {
  scheduledReminderTimers.delete(String(rideId));
  const ride = await Ride.findById(rideId).select('driverId userId status scheduledAt pickupAddress legType serviceType');
  if (!ride || [RIDE_STATUS.CANCELLED, RIDE_STATUS.COMPLETED].includes(ride.status) || !ride.driverId) {
    return;
  }
  const isReturn = ride.legType === 'return';
  const reminderTitle = isReturn ? 'Return pickup soon' : 'Scheduled trip soon';
  const reminderBody = ride.pickupAddress
    ? `Pickup in ~15 min at ${ride.pickupAddress}`
    : 'Your scheduled pickup is in about 15 minutes.';
  const reminderData = {
    type: 'scheduled_reminder',
    rideId: String(ride._id),
    legType: ride.legType || '',
    title: reminderTitle,
    body: reminderBody,
    pickupAddress: ride.pickupAddress || '',
    scheduledAt: ride.scheduledAt ? new Date(ride.scheduledAt).toISOString() : '',
  };
  sendPushNotificationToEntities({
    driverIds: [String(ride.driverId)],
    title: reminderTitle,
    body: reminderBody,
    dataOnly: true,
    collapseKey: `ride_reminder_driver_${String(ride._id)}`,
    data: reminderData,
  }).catch((error) => {
    console.error('Failed to send driver scheduled ride reminder', String(rideId), error?.message || error);
  });
  sendPushNotificationToEntities({
    userIds: [String(ride.userId)],
    title: reminderTitle,
    body: reminderBody,
    collapseKey: `ride_reminder_user_${String(ride._id)}`,
    data: reminderData,
  }).catch((error) => {
    console.error('Failed to send user scheduled ride reminder', String(rideId), error?.message || error);
  });
  await Ride.updateOne({ _id: ride._id }, { $set: { scheduledReminderSentAt: new Date() } }).catch(() => null);
  // Live socket alert (in addition to the push) so a driver with the app open gets a
  // ringing, must-acknowledge reminder — a push alone is easy to miss.
  emitToRoom(getDriverRoom(ride.driverId), 'scheduledRideReminder', {
    rideId: String(ride._id),
    pickupAddress: ride.pickupAddress || '',
    scheduledAt: ride.scheduledAt || null,
    legType: ride.legType || '',
  });
};

export const notifyScheduledRideStarted = async (ride) => {
  if (!ride?._id) return;
  const serializedUser = serializeRideRealtime(ride, { audience: RIDE_AUDIENCE.USER });
  const serializedDriver = serializeRideRealtime(ride, { audience: RIDE_AUDIENCE.DRIVER });
  const payload = {
    rideId: String(ride._id),
    room: getRideRoom(ride._id),
    status: ride.status,
    liveStatus: ride.liveStatus,
    scheduledAt: ride.scheduledAt || null,
    scheduledLiveAt: ride.scheduledLiveAt || null,
  };
  emitToRoom(getUserRoom(ride.userId?._id || ride.userId), 'ride:scheduled:started', payload);
  emitToRoom(getRideRoom(ride._id), 'ride:scheduled:started', payload);
  emitToRoom(getUserRoom(ride.userId?._id || ride.userId), SOCKET_EVENTS.RIDE_STATE, serializedUser);
  if (ride.driverId) {
    emitToRoom(getDriverRoom(ride.driverId?._id || ride.driverId), SOCKET_EVENTS.RIDE_STATE, serializedDriver);
  }
  sendPushNotificationToEntities({
    userIds: [String(ride.userId?._id || ride.userId)],
    title: 'Driver is on the way',
    body: 'Your driver has started your scheduled ride.',
    collapseKey: `ride_started_${String(ride._id)}`,
    data: { type: 'scheduled_started', rideId: String(ride._id) },
  }).catch(() => null);
};

// Sweep every 60s so reminders still fire even if the server restarted after booking.
setInterval(() => {
  const now = Date.now();
  const horizon = new Date(now + SCHEDULED_REMINDER_LEAD_MS);
  Ride.find({
    scheduledAt: { $ne: null, $lte: horizon, $gte: new Date(now - 5 * 60 * 1000) },
    scheduledLiveAt: null,
    scheduledReminderSentAt: null,
    driverId: { $ne: null },
    status: RIDE_STATUS.ACCEPTED,
  })
    .select('_id')
    .limit(20)
    .lean()
    .then((rows) => {
      for (const row of rows) {
        sendScheduledLegReminder(row._id).catch(() => null);
      }
    })
    .catch(() => null);
}, 60 * 1000);

export const startDispatchFlow = async (ride, { forceRestart = false } = {}) => {
  if (!ride?._id) {
    return;
  }

  if (isDispatchBlockedByAdvance(ride)) {
    return;
  }

  if (!forceRestart && hasLocalDispatchFlow(ride._id)) {
    return;
  }

  stopDispatchFlow(ride._id, { releaseLease: false });

  const ownsDispatch = await ensureDispatchLease(ride._id);
  if (!ownsDispatch) {
    return;
  }

  const scheduledAt = ride?.scheduledAt ? new Date(ride.scheduledAt) : null;
  const delayMs = scheduledAt ? scheduledAt.getTime() - Date.now() : 0;
  const bookingMode = String(ride?.bookingMode || 'normal').trim().toLowerCase();
  const shouldDispatchImmediately = bookingMode === 'bidding';

  if (!shouldDispatchImmediately && scheduledAt && Number.isFinite(delayMs) && delayMs > SCHEDULED_REMINDER_LEAD_MS) {
    const rideId = String(ride._id);
    const timer = setTimeout(() => {
      scheduledDispatchTimers.delete(rideId);
      dispatchAttempt(ride._id, 0).catch((error) => {
        console.error('Scheduled dispatch failed', error);
      });
    }, delayMs);

    scheduledDispatchTimers.set(rideId, timer);
    // Arm a reminder before the scheduled time (admin rt_reminder_lead_min, default 15 min), for
    // whoever pre-accepts this scheduled ride.
    const custom = await getCustomizationSettings().catch(() => ({}));
    const leadMin = Number(custom?.rt_reminder_lead_min);
    const leadMs = Number.isFinite(leadMin) && leadMin > 0 ? leadMin * 60 * 1000 : SCHEDULED_REMINDER_LEAD_MS;
    const reminderDelayMs = delayMs - leadMs;
    if (reminderDelayMs > 0) {
      const reminderTimer = setTimeout(() => {
        sendScheduledLegReminder(rideId).catch((error) => {
          console.error('Scheduled reminder failed', error);
        });
      }, reminderDelayMs);
      scheduledReminderTimers.set(rideId, reminderTimer);
    }
    return;
  }

  const dispatchConfig = await resolveTransportDispatchConfig();
  if (dispatchConfig.openPoolEnabled) {
    // Park the ride in the Available Rides list from booking, in parallel with the alert waves
    // (closeOffers:false keeps the alerts running). The filter inside skips scheduled/bidding rides,
    // and goods rides reach here only once their advance is paid.
    await moveRideToOpenPool(ride._id, dispatchConfig.settings, {
      durationMs: dispatchConfig.openPoolDurationMs,
      closeOffers: false,
    }).catch(() => null);
  }

  try {
    await dispatchAttempt(ride._id, 0);
  } catch (error) {
    console.error('Initial dispatch attempt failed', error);
  }
};

export const restoreScheduledDispatches = async () => {
  const rides = await Ride.find({
    status: RIDE_STATUS.SEARCHING,
    liveStatus: RIDE_LIVE_STATUS.SEARCHING,
    'goodsAdvance.status': { $ne: 'pending' },
  }).select('_id scheduledAt bookingMode dispatchTracking goodsAdvance.status');

  for (const ride of rides) {
    if (hasLocalDispatchFlow(ride._id)) {
      continue;
    }

    await startDispatchFlow(ride);
  }
};

// Goods bookings that were never paid for are cancelled so they do not linger
// as "searching" forever (and so the rider's active-ride slot is freed).
export const expireStaleAdvanceRides = async () => {
  const cutoff = new Date(Date.now() - GOODS_ADVANCE_PAYMENT_WINDOW_MS);
  const stale = await Ride.find({
    status: RIDE_STATUS.SEARCHING,
    'goodsAdvance.status': 'pending',
    createdAt: { $lt: cutoff },
  }).select('_id');

  for (const item of stale) {
    const ride = await Ride.findOneAndUpdate(
      { _id: item._id, status: RIDE_STATUS.SEARCHING, 'goodsAdvance.status': 'pending' },
      {
        status: RIDE_STATUS.CANCELLED,
        liveStatus: RIDE_LIVE_STATUS.CANCELLED,
        cancellation: buildRideCancellation({ by: 'system', code: 'advance_not_paid', reason: 'Advance payment was not completed in time' }),
      },
      { returnDocument: 'after' },
    );

    if (!ride) {
      continue;
    }
    await releaseRideWalletHold({ rideId: ride._id, reason: 'advance not paid in time' }).catch(() => null);

    if (ride.deliveryId) {
      await Delivery.findByIdAndUpdate(ride.deliveryId, { status: ride.status, liveStatus: ride.liveStatus });
    }

    await User.updateOne({ _id: ride.userId, currentRideId: ride._id }, { currentRideId: null });

    emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
      rideId: String(ride._id),
      room: getRideRoom(ride._id),
      reason: 'Advance payment was not completed in time',
    });
  }
};

/**
 * Open pool expiry: a ride parked in the open pool that no driver accepted before
 * openPoolExpiresAt is now cancelled for real (refund + rider notify), the same way
 * closeRideAsUnmatched would have, so the "Available Rides" list self-cleans.
 */
export const expireOpenPoolRides = async () => {
  const stale = await Ride.find({
    isOpenPool: true,
    status: RIDE_STATUS.SEARCHING,
    openPoolExpiresAt: { $lte: new Date() },
  }).select('_id').limit(500);

  for (const item of stale) {
    const ride = await Ride.findOneAndUpdate(
      { _id: item._id, isOpenPool: true, status: RIDE_STATUS.SEARCHING, driverId: null },
      {
        status: RIDE_STATUS.CANCELLED,
        liveStatus: RIDE_LIVE_STATUS.CANCELLED,
        biddingStatus: 'expired',
        isOpenPool: false,
        cancellation: buildRideCancellation({ by: 'system', code: 'open_pool_expired', reason: 'No driver accepted within the open pool window' }),
      },
      { returnDocument: 'after' },
    );

    if (!ride) {
      continue;
    }
    await releaseRideWalletHold({ rideId: ride._id, reason: 'open pool expired' }).catch(() => null);

    if (ride.deliveryId) {
      await Delivery.findByIdAndUpdate(ride.deliveryId, { status: ride.status, liveStatus: ride.liveStatus });
    }

    await User.updateOne({ _id: ride.userId, currentRideId: ride._id }, { currentRideId: null });
    await refundGoodsAdvanceForRide(ride._id, 'open_pool_expired');

    emitToRoom(getUserRoom(ride.userId), 'rideCancelled', {
      rideId: String(ride._id),
      room: getRideRoom(ride._id),
      reason: 'No drivers accepted the ride request',
    });

    emitToRoom(getRideRoom(ride._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
      rideId: String(ride._id),
      status: ride.status,
      liveStatus: ride.liveStatus,
    });
  }
};

/**
 * A driver left flagged `isOnRide` with no live ride is excluded from matching until
 * they go online again. The sweep clears the flag for drivers who have no accepted or
 * ongoing ride any more.
 */
export const healStaleDriverOnRideFlags = async () => {
  const flagged = await Driver.find({ isOnRide: true }).select('_id').limit(500).lean();
  if (!flagged.length) {
    return 0;
  }

  const ids = flagged.map((driver) => driver._id);
  const busyDriverIds = new Set(
    (await Ride.distinct('driverId', {
      driverId: { $in: ids },
      status: { $in: [RIDE_STATUS.ACCEPTED, RIDE_STATUS.ONGOING] },
    })).map((id) => String(id)),
  );
  const staleIds = ids.filter((id) => !busyDriverIds.has(String(id)));

  if (staleIds.length) {
    await Driver.updateMany({ _id: { $in: staleIds }, isOnRide: true }, { isOnRide: false });
  }

  return staleIds.length;
};

// On-demand round-trip returns the rider never requested: after rt_pickup_timeout_hours past the
// onward completion, mark the return cancelled so it doesn't hang forever. Nothing is held for an
// unrequested on-demand return, so there is nothing to refund.
// ponytail: rt_auto_cancel_refund_pct only bites if a future model pre-charges the return fare.
const sweepExpiredOnDemandReturns = async () => {
  const c = await getCustomizationSettings().catch(() => ({}));
  const hours = Number(c.rt_pickup_timeout_hours) || 0;
  if (hours <= 0) return 0;
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
  const stale = await Ride.find({
    tripMode: 'round_trip',
    legType: 'onward',
    returnMode: 'on_demand',
    returnStatus: 'awaiting_request',
    completedAt: { $lte: cutoff },
  }).select('_id userId').limit(100);
  for (const parent of stale) {
    // Guard on the status so a just-arrived "Pick me up" request isn't clobbered.
    await Ride.updateOne({ _id: parent._id, returnStatus: 'awaiting_request' }, { $set: { returnStatus: 'cancelled' } });
    emitToRoom(getUserRoom(parent.userId), 'roundTrip:returnExpired', { parentRideId: String(parent._id) });
  }
  return stale.length;
};

export const startDispatchRecoveryLoop = () => {
  if (dispatchRecoveryTimer) {
    return;
  }

  dispatchRecoveryTimer = setInterval(() => {
    restoreScheduledDispatches().catch((error) => {
      console.error('Dispatch recovery sweep failed', error);
    });
    expireStaleAdvanceRides().catch((error) => {
      console.error('Stale goods advance sweep failed', error);
    });
    expireOpenPoolRides().catch((error) => {
      console.error('Open pool expiry sweep failed', error);
    });
    healStaleDriverOnRideFlags().catch((error) => {
      console.error('Stale isOnRide sweep failed', error);
    });
    sweepExpiredOnDemandReturns().catch((error) => {
      console.error('On-demand return expiry sweep failed', error);
    });
    // Backstop: a wallet hold left on a cancelled ride goes back to the rider.
    releaseStaleRideWalletHolds().catch((error) => {
      console.error('Stale wallet hold sweep failed', error);
    });
    // Cashfree orders whose webhook or app verify never arrived.
    import('../payments/services/paymentOrderService.js')
      .then(({ reconcilePaymentOrders }) => reconcilePaymentOrders())
      .catch((error) => {
        console.error('Payment order reconcile sweep failed', error);
      });
    // Online bookings the rider never paid: the platform credits the driver after the admin-set hours.
    import('./ridePaymentService.js')
      .then(({ coverUnpaidOnlineRides }) => coverUnpaidOnlineRides())
      .catch((error) => {
        console.error('Unpaid online ride cover sweep failed', error);
      });
  }, DISPATCH_RECOVERY_INTERVAL_MS);

  dispatchRecoveryTimer.unref?.();
};

export const notifyLateAvailableDriver = async (driverId) => {
  if (!driverId || activeDispatches.size === 0) {
    return;
  }

  const driverKey = String(driverId);
  const lastNotifiedAt = lateDriverNotificationTimestamps.get(driverKey) || 0;
  if (Date.now() - lastNotifiedAt < LATE_DRIVER_NOTIFICATION_COOLDOWN_MS) {
    return;
  }

  if (lateDriverNotificationInflight.has(driverKey)) {
    return lateDriverNotificationInflight.get(driverKey);
  }

  const notifyPromise = (async () => {
    lateDriverNotificationTimestamps.set(driverKey, Date.now());

    const driver = await Driver.findById(driverId)
      .select('_id isOnline isOnRide wallet location zoneId vehicleTypeId vehicleType vehicleIconType');

    if (!driver?.isOnline || driver?.isOnRide || driver?.wallet?.isBlocked || !driver?.location?.coordinates?.length) {
      return;
    }

    const dispatchConfig = await resolveTransportDispatchConfig();
    const activeRideIds = Array.from(activeDispatches.keys());

    for (const rideId of activeRideIds) {
      const ride = await Ride.findById(rideId).populate('userId', 'name phone countryCode rating ratingCount');

      if (!ride || ride.status !== RIDE_STATUS.SEARCHING) {
        continue;
      }

      const dispatchState = getDispatchState(rideId);

      if (
        dispatchState.notifiedDriverIds.includes(driverKey) ||
        dispatchState.rejectedDriverIds.includes(driverKey)
      ) {
        continue;
      }

      const attemptIndex = Number.isInteger(dispatchState.radiusIndex) ? dispatchState.radiusIndex : 0;
      const radius = getAttemptRadiusMeters(
        dispatchConfig.baseDistanceMeters || dispatchConfig.maxDistanceMeters,
        attemptIndex,
      );
      const dispatchVehicleTypeIds = getDispatchVehicleTypeIds(ride);
      const { zone, drivers, searchRadiusMeters } = await matchDispatchDrivers({
        ride,
        radius,
        dispatchVehicleTypeIds,
        driverRadius: dispatchConfig.driverRadius,
      });

      const matchedDriver = drivers.find((item) => String(item._id) === driverKey);
      if (!matchedDriver) {
        continue;
      }

      const effectiveRadius = Number.isFinite(searchRadiusMeters) && searchRadiusMeters > 0
        ? searchRadiusMeters
        : radius;

      const nextNotifiedDriverIds = [...dispatchState.notifiedDriverIds, driverKey];
      const nextDriverIds = dispatchConfig.dispatchType === 'broadcast'
        ? [...new Set([...dispatchState.driverIds, driverKey])]
        : dispatchState.driverIds.length
          ? dispatchState.driverIds
          : [driverKey];

      saveDispatchState(rideId, {
        driverIds: nextDriverIds,
        notifiedDriverIds: nextNotifiedDriverIds,
      });

      await emitRideRequestToDrivers({
        ride,
        targetDrivers: [matchedDriver],
        zone,
        effectiveRadius,
        dispatchVehicleTypeIds,
        dispatchConfig,
        attemptIndex,
      });
    }
  })()
    .finally(() => {
      lateDriverNotificationInflight.delete(driverKey);
    });

  lateDriverNotificationInflight.set(driverKey, notifyPromise);
  return notifyPromise;
};

export const notifyRideAccepted = async (ride) => {
  const state = getDispatchState(ride._id);
  const tracked = await Ride.findById(ride._id).select('dispatchTracking.notifiedDriverIds').lean().catch(() => null);
  const offeredDriverIds = offeredDriverIdsFor(tracked, state);
  const keepReminder = Boolean(
    ride?.scheduledAt &&
    !ride?.scheduledLiveAt &&
    new Date(ride.scheduledAt).getTime() > Date.now(),
  );
  stopDispatchFlow(ride._id, { keepReminder });
  await persistDispatchTrackingProgress({ rideId: ride._id, reset: true }).catch(() => null);

  // Once one driver wins the race, the rider is updated and the rest are told to stop.
  const populatedRide = await Ride.findById(ride._id).populate(
    'driverId',
    'name phone profileImage vehicleTypeId vehicleType vehicleIconType vehicleNumber vehicleColor vehicleMake vehicleModel vehicleImage rating',
  );

  if (!populatedRide) {
    return;
  }

  emitToRoom(getUserRoom(populatedRide.userId), 'rideAccepted', {
    rideId: String(populatedRide._id),
    room: getRideRoom(populatedRide._id),
    type: populatedRide.serviceType || 'ride',
    serviceType: populatedRide.serviceType || 'ride',
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    scheduledAt: populatedRide.scheduledAt || null,
    scheduledLiveAt: populatedRide.scheduledLiveAt || null,
    otp: populatedRide.otp || '',
    vehicleIconType: populatedRide.vehicleIconType || '',
    vehicleIconUrl: populatedRide.vehicleIconUrl || '',
    driver: populatedRide.driverId,
    parcel: withoutParcelSelfies(populatedRide.parcel?.toObject ? populatedRide.parcel.toObject() : populatedRide.parcel) || null,
  });

  emitToRoom(getUserRoom(populatedRide.userId), SOCKET_EVENTS.RIDE_STATE, {
    rideId: String(populatedRide._id),
    room: getRideRoom(populatedRide._id),
    type: populatedRide.serviceType || 'ride',
    serviceType: populatedRide.serviceType || 'ride',
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    scheduledAt: populatedRide.scheduledAt || null,
    scheduledLiveAt: populatedRide.scheduledLiveAt || null,
    // isPaid, amountToCollect, canPayOnline... like every other ride payload
    ...serializeRidePaymentState(populatedRide),
    fare: populatedRide.fare,
    estimatedDistanceMeters: populatedRide.estimatedDistanceMeters || 0,
    estimatedDurationMinutes: populatedRide.estimatedDurationMinutes || 0,
    paymentMethod: populatedRide.paymentMethod,
    otp: populatedRide.otp || '',
    vehicleIconType: populatedRide.vehicleIconType || '',
    vehicleIconUrl: populatedRide.vehicleIconUrl || '',
    parcel: withoutParcelSelfies(populatedRide.parcel?.toObject ? populatedRide.parcel.toObject() : populatedRide.parcel) || null,
    intercity: populatedRide.intercity || null,
    // no commissionAmount / driverEarnings: this goes to the rider
    pickupLocation: populatedRide.pickupLocation,
    pickupAddress: populatedRide.pickupAddress || '',
    dropLocation: populatedRide.dropLocation,
    dropAddress: populatedRide.dropAddress || '',
    acceptedAt: populatedRide.acceptedAt,
    startedAt: populatedRide.startedAt,
    completedAt: populatedRide.completedAt,
    lastDriverLocation: populatedRide.lastDriverLocation?.coordinates?.length
      ? {
          type: populatedRide.lastDriverLocation.type,
          coordinates: populatedRide.lastDriverLocation.coordinates,
          heading: populatedRide.lastDriverLocation.heading,
          speed: populatedRide.lastDriverLocation.speed,
          updatedAt: populatedRide.lastDriverLocation.updatedAt,
        }
      : null,
    driver: populatedRide.driverId,
  });

  emitToRoom(getRideRoom(populatedRide._id), SOCKET_EVENTS.RIDE_STATUS_UPDATED, {
    rideId: String(populatedRide._id),
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    acceptedAt: populatedRide.acceptedAt,
  });

  emitToRoom(getDriverRoom(populatedRide.driverId._id), 'rideAccepted', {
    rideId: String(populatedRide._id),
    room: getRideRoom(populatedRide._id),
    status: populatedRide.status,
    liveStatus: populatedRide.liveStatus,
    acceptedAt: populatedRide.acceptedAt,
    // No OTP here: the driver gets it from the rider at the pickup.
    // Normal, scheduled and bid accepts all end here: tells the driver app to open the selfie screen.
    acceptSelfieRequired: !populatedRide.acceptSelfie?.imageUrl,
  });

  emitToRoom(getRideRoom(populatedRide._id), 'rideRequestClosed', {
    rideId: String(populatedRide._id),
        acceptedDriverId: String(populatedRide.driverId._id),
        notifiedDriverIds: offeredDriverIds,
        reason: 'accepted-by-another-driver',
  });

  closeOfferForDrivers(
    populatedRide._id,
    offeredDriverIds,
    { acceptedDriverId: String(populatedRide.driverId._id), reason: 'accepted-by-another-driver' },
    { skipPushFor: [String(populatedRide.driverId._id)] },
  );

  sendPushNotificationToEntities({
    userIds: [String(populatedRide.userId)],
    title: 'Ride accepted',
    body: populatedRide.driverId?.name
      ? `${populatedRide.driverId.name} accepted your request.`
      : 'A driver accepted your request.',
    data: {
      type: 'ride_accepted',
      rideId: String(populatedRide._id),
      serviceType: populatedRide.serviceType || 'ride',
      driverId: String(populatedRide.driverId?._id || ''),
    },
  }).catch((error) => {
    console.error('Failed to send user ride-accepted push notification', error);
  });
};

export const notifyRideBidUpdated = async ({ ride, bid }) => {
  const safeRide = ride?._id ? ride : await Ride.findById(ride?.rideId || ride);

  if (!safeRide) {
    return;
  }

  const payload = {
    rideId: String(safeRide._id),
    bookingMode: safeRide.bookingMode || 'normal',
    pricingNegotiationMode: safeRide.pricingNegotiationMode || 'none',
    biddingStatus: safeRide.biddingStatus || 'none',
    fare: Number(safeRide.fare || 0),
    baseFare: Number(safeRide.baseFare || safeRide.fare || 0),
    bidFloorFare: Number(safeRide.bidFloorFare ?? safeRide.baseFare ?? safeRide.fare ?? 0),
    userMaxBidFare: Number(safeRide.userMaxBidFare || safeRide.fare || 0),
    bidCeilingMaxFare: Number(safeRide.bidCeilingMaxFare || safeRide.userMaxBidFare || safeRide.fare || 0),
    bidStepAmount: Number(safeRide.bidStepAmount || 10),
    fareIncreaseWaitMinutes: Number(safeRide.fareIncreaseWaitMinutes || 0),
    nextFareIncreaseAt: safeRide.nextFareIncreaseAt || null,
    bid,
  };

  emitToRoom(getUserRoom(safeRide.userId), 'rideBidUpdated', payload);
  emitToRoom(getRideRoom(safeRide._id), 'rideBidUpdated', payload);
};

export const notifyRideBiddingUpdated = async (ride) => {
  const safeRide = ride?._id ? ride : await Ride.findById(ride);

  if (!safeRide) {
    return;
  }

  const payload = {
    rideId: String(safeRide._id),
    bookingMode: safeRide.bookingMode || 'normal',
    pricingNegotiationMode: safeRide.pricingNegotiationMode || 'none',
    biddingStatus: safeRide.biddingStatus || 'none',
    fare: Number(safeRide.fare || 0),
    baseFare: Number(safeRide.baseFare || safeRide.fare || 0),
    bidFloorFare: Number(safeRide.bidFloorFare ?? safeRide.baseFare ?? safeRide.fare ?? 0),
    userMaxBidFare: Number(safeRide.userMaxBidFare || safeRide.fare || 0),
    bidCeilingMaxFare: Number(safeRide.bidCeilingMaxFare || safeRide.userMaxBidFare || safeRide.fare || 0),
    bidStepAmount: Number(safeRide.bidStepAmount || 10),
    fareIncreaseWaitMinutes: Number(safeRide.fareIncreaseWaitMinutes || 0),
    nextFareIncreaseAt: safeRide.nextFareIncreaseAt || null,
  };

  emitToRoom(getUserRoom(safeRide.userId), 'rideBiddingUpdated', payload);
  emitToRoom(getRideRoom(safeRide._id), 'rideBiddingUpdated', payload);

  const dispatchState = getDispatchState(safeRide._id);
  for (const driverId of dispatchState.notifiedDriverIds) {
    emitToDriver(driverId, 'rideBiddingUpdated', payload);
  }
};
