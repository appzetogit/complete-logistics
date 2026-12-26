import { normalizePoint } from '../../../../utils/geo.js';
import { RIDE_LIVE_STATUS } from '../../constants/index.js';
import { emitRideStateToParticipants, getDriverRoom } from '../../services/dispatchService.js';
import {
  appendRideMessageWithParticipants,
  getActiveRideForIdentity,
  getRideDetails,
  getRideRoom,
  audienceForRole,
  serializeRideRealtime,
  updateRideDriverLocation,
  updateRideLifecycle,
} from '../../services/rideService.js';
import {
  mirrorRideDriverLocation,
  mirrorRideRealtimeState,
} from '../../services/rideRealtimeSyncService.js';
import { notifyRideMessageRecipient } from '../../services/rideChatPushService.js';
import { authorizeRideRoomAccess } from '../middleware/rideRoomAuth.js';
import { SOCKET_EVENTS } from '../events.js';
import { clearDriverRoute, updateDriverRoute } from '../services/driverRouteService.js';

const driverLifecycleStatuses = new Set([
  RIDE_LIVE_STATUS.ACCEPTED,
  RIDE_LIVE_STATUS.ARRIVING,
  // Parcel-only loading/handover steps. The service layer rejects them on a
  // passenger ride, so listing them here only widens what may be attempted.
  RIDE_LIVE_STATUS.GOODS_LOADED,
  RIDE_LIVE_STATUS.STARTED,
  RIDE_LIVE_STATUS.ARRIVED,
  RIDE_LIVE_STATUS.GOODS_DELIVERED,
  RIDE_LIVE_STATUS.COMPLETED,
]);
const RIDE_LOCATION_PERSIST_MIN_DISTANCE_METERS = 12;
const RIDE_LOCATION_PERSIST_MAX_INTERVAL_MS = 4000;
const rideLocationPersistState = new Map();

const toRadians = (value) => Number(value || 0) * (Math.PI / 180);

const getDistanceMeters = (first = [], second = []) => {
  const [firstLng, firstLat] = first;
  const [secondLng, secondLat] = second;

  if (![firstLng, firstLat, secondLng, secondLat].every((value) => Number.isFinite(Number(value)))) {
    return Number.POSITIVE_INFINITY;
  }

  const earthRadiusMeters = 6371000;
  const deltaLat = toRadians(Number(secondLat) - Number(firstLat));
  const deltaLng = toRadians(Number(secondLng) - Number(firstLng));
  const startLat = toRadians(firstLat);
  const endLat = toRadians(secondLat);
  const haversine = Math.sin(deltaLat / 2) ** 2 +
    Math.cos(startLat) * Math.cos(endLat) * Math.sin(deltaLng / 2) ** 2;

  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
};

export const registerRideSocketHandlers = ({ io, socket, onAsync }) => {
  const emitRideState = (ride) => {
    const payload = emitRideStateToParticipants(ride);
    setImmediate(() => {
      mirrorRideRealtimeState(payload).catch(() => {});
    });
    return payload;
  };

  socket.on(
    SOCKET_EVENTS.RIDE_JOIN,
    onAsync(socket, async ({ rideId }) => {
      if (!rideId) {
        throw new Error('rideId is required');
      }

      const ride = await authorizeRideRoomAccess({ socket, rideId });
      const room = getRideRoom(ride._id);
      socket.join(room);

      socket.emit(SOCKET_EVENTS.RIDE_JOINED, {
        rideId: String(ride._id),
        room,
      });

      const activeRide = await getActiveRideForIdentity({
        role: socket.auth.role,
        entityId: socket.auth.sub,
      });

      if (activeRide && String(activeRide._id) === String(ride._id)) {
        const payload = serializeRideRealtime(activeRide, { audience: audienceForRole(socket.auth.role) });
        socket.emit(SOCKET_EVENTS.RIDE_STATE, payload);
        setImmediate(() => {
          mirrorRideRealtimeState(payload).catch(() => {});
        });
      }
    }),
  );

  socket.on(
    SOCKET_EVENTS.RIDE_REJOIN_CURRENT,
    onAsync(socket, async () => {
      const ride = await getActiveRideForIdentity({
        role: socket.auth.role,
        entityId: socket.auth.sub,
      });

      if (!ride) {
        socket.emit(SOCKET_EVENTS.RIDE_STATE, null);
        return;
      }

      const room = getRideRoom(ride._id);
      socket.join(room);
      socket.emit(SOCKET_EVENTS.RIDE_JOINED, {
        rideId: String(ride._id),
        room,
        rejoined: true,
      });
      const payload = serializeRideRealtime(ride, { audience: audienceForRole(socket.auth.role) });
      socket.emit(SOCKET_EVENTS.RIDE_STATE, payload);
      setImmediate(() => {
        mirrorRideRealtimeState(payload).catch(() => {});
      });
    }),
  );

  socket.on(
    SOCKET_EVENTS.RIDE_DRIVER_LOCATION_UPDATE,
    onAsync(socket, async ({ rideId, coordinates, heading, speed }) => {
      if (socket.auth.role !== 'driver') {
        throw new Error('Only drivers can update live ride location');
      }

      await authorizeRideRoomAccess({ socket, rideId });
      const normalizedCoordinates = normalizePoint(coordinates, 'coordinates');
      const persistKey = `${rideId}:${socket.auth.sub}`;
      const now = Date.now();
      const previousPersistState = rideLocationPersistState.get(persistKey) || {};
      const distanceFromPrevious = Array.isArray(previousPersistState.coordinates)
        ? getDistanceMeters(previousPersistState.coordinates, normalizedCoordinates)
        : Number.POSITIVE_INFINITY;
      const shouldPersistLocation = !Array.isArray(previousPersistState.coordinates) ||
        distanceFromPrevious >= RIDE_LOCATION_PERSIST_MIN_DISTANCE_METERS ||
        now - Number(previousPersistState.persistedAt || 0) >= RIDE_LOCATION_PERSIST_MAX_INTERVAL_MS;
      const fallbackLocationUpdate = {
        rideId: String(rideId),
        coordinates: normalizedCoordinates,
        heading: Number.isFinite(Number(heading)) ? Number(heading) : null,
        speed: Number.isFinite(Number(speed)) ? Number(speed) : null,
        updatedAt: new Date().toISOString(),
      };
      const locationUpdate = shouldPersistLocation
        ? await updateRideDriverLocation({
            rideId,
            driverId: socket.auth.sub,
            coordinates: normalizedCoordinates,
            heading,
            speed,
          })
        : fallbackLocationUpdate;

      io.to(getRideRoom(rideId)).emit(SOCKET_EVENTS.RIDE_DRIVER_LOCATION_UPDATED, locationUpdate);
      if (shouldPersistLocation) {
        setImmediate(() => {
          mirrorRideDriverLocation({
            rideId,
            coordinates: locationUpdate.coordinates,
            heading: locationUpdate.heading,
            speed: locationUpdate.speed,
          }).catch(() => {});
        });
      }

      rideLocationPersistState.set(persistKey, {
        coordinates: normalizedCoordinates,
        persistedAt: shouldPersistLocation ? now : Number(previousPersistState.persistedAt || 0),
      });

      updateDriverRoute({
        io,
        rideId,
        driverId: socket.auth.sub,
        coordinates: normalizedCoordinates,
      });
    }),
  );

  socket.on(
    SOCKET_EVENTS.RIDE_STATUS_UPDATE,
    onAsync(socket, async ({ rideId, status, paymentMethod, proofImageUrl, proofNote, receivedBy, selfieImageUrl, coordinates, otp, endTripEarly, cashReceived }) => {
      if (socket.auth.role !== 'driver') {
        throw new Error('Only drivers can update ride status');
      }

      if (!driverLifecycleStatuses.has(status)) {
        throw new Error('Unsupported ride status transition');
      }

      await authorizeRideRoomAccess({ socket, rideId });

      const ride = await updateRideLifecycle({
        rideId,
        driverId: socket.auth.sub,
        nextStatus: status,
        paymentMethod,
        proofImageUrl,
        proofNote,
        receivedBy,
        selfieImageUrl,
        // [lng, lat] of the driver now (checked against the pickup / drop radius), and the start-trip OTP.
        coordinates,
        otp,
        endTripEarly, // "arrived" short of the drop: the rider got off early (passenger rides)
        cashReceived, // "Cash received" on completing a cash ride
      });
      const populatedRide = await getRideDetails(rideId);

      const payload = {
        rideId: String(populatedRide._id),
        status: populatedRide.status,
        liveStatus: populatedRide.liveStatus,
        acceptedAt: populatedRide.acceptedAt,
        arrivedAt: populatedRide.arrivedAt,
        startedAt: populatedRide.startedAt,
        completedAt: populatedRide.completedAt,
      };

      io.to(getRideRoom(rideId)).emit(SOCKET_EVENTS.RIDE_STATUS_UPDATED, payload);
      emitRideState(populatedRide);

      if (status === RIDE_LIVE_STATUS.COMPLETED) {
        const walletUpdate = ride.$locals?.walletUpdate;
        if (walletUpdate) {
          io.to(getDriverRoom(socket.auth.sub)).emit('driver:wallet:updated', {
            wallet: walletUpdate.wallet,
            transaction: walletUpdate.transaction,
          });
        }
        clearDriverRoute(socket.auth.sub);
        rideLocationPersistState.delete(`${rideId}:${socket.auth.sub}`);
      }
    }),
  );

  socket.on(
    SOCKET_EVENTS.RIDE_MESSAGE_SEND,
    onAsync(socket, async ({ rideId, message }) => {
      await authorizeRideRoomAccess({ socket, rideId });

      const { message: savedMessage, participants } = await appendRideMessageWithParticipants({
        rideId,
        role: socket.auth.role,
        senderId: socket.auth.sub,
        message,
      });

      io.to(getRideRoom(rideId)).emit(SOCKET_EVENTS.RIDE_MESSAGE_NEW, savedMessage);

      // The other person may have the app in the background or closed: tell them with a push. A failed push
      // never fails the chat message.
      notifyRideMessageRecipient({ savedMessage, participants }).catch((error) => {
        console.error('[ride-chat] push failed', rideId, error?.message || error);
      });
    }),
  );

  // A driver who pre-accepted a scheduled ride taps "Start trip" near pickup time.
  // No lifecycle change (the ride is already ACCEPTED) — this only tells the rider
  // to leave the scheduled-waiting screen and go live, so live tracking starts
  // exactly when the driver begins, not at pre-accept and not on a clock.
  socket.on(
    SOCKET_EVENTS.RIDE_SCHEDULED_GO_LIVE,
    onAsync(socket, async ({ rideId }) => {
      if (socket.auth.role !== 'driver') {
        throw new Error('Only drivers can start a scheduled ride');
      }
      if (!rideId) {
        throw new Error('rideId is required');
      }
      const ride = await authorizeRideRoomAccess({ socket, rideId });
      if (String(ride.driverId || '') !== String(socket.auth.sub)) {
        throw new Error('Driver is not assigned to this ride');
      }
      io.to(getRideRoom(rideId)).emit(SOCKET_EVENTS.RIDE_SCHEDULED_STARTED, {
        rideId: String(ride._id),
      });
    }),
  );
};
