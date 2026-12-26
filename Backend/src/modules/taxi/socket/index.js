import { Server } from 'socket.io';
import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/ApiError.js';
import { createSocketAdapter } from '../../../infrastructure/redis/redisClient.js';
import { normalizePoint, toPoint } from '../../../utils/geo.js';
import { Driver } from '../driver/models/Driver.js';
import {
  broadcastSupportMessage,
  createSupportMessage,
  getSupportParticipantRoom,
  getSupportRoom,
  getSupportRoleRoom,
  markSupportMessagesAsRead,
  parseSupportConversationKey,
  setSupportChatServer,
} from '../chat/services/supportChatService.js';
import {
  addSocketSubscriptions,
  joinRideRoom,
  markDriverRejectedFromDispatch,
  notifyLateAvailableDriver,
  emitOpenRideOffersToDriver,
  notifyRideAccepted,
  notifyRideBidUpdated,
  notifyScheduledRideStarted,
  setSocketServer,
  startDispatchFlow,
} from '../services/dispatchService.js';
import { findZoneByPickup } from '../services/matchingService.js';
import { acceptRideAssignment, createRideRecord, getRideRoom, goLiveScheduledRide, submitRideBid } from '../services/rideService.js';
import { SOCKET_EVENTS } from './events.js';
import { registerRideSocketHandlers } from './handlers/rideSocketHandler.js';
import { authorizeRideRoomAccess } from './middleware/rideRoomAuth.js';
import { attachSocketAuth } from './middleware/socketAuth.js';
import { clearDriverRoute } from './services/driverRouteService.js';
import { consumeScopedRateLimit } from '../middlewares/rateLimitMiddleware.js';

const DRIVER_LOCATION_WRITE_MIN_DISTANCE_METERS = 25;
const DRIVER_LOCATION_WRITE_MAX_INTERVAL_MS = 15000;
const DRIVER_ZONE_REFRESH_MIN_DISTANCE_METERS = 120;
const DRIVER_ZONE_REFRESH_MAX_INTERVAL_MS = 60000;
const driverLocationState = new Map();

const getSocketClientIp = (socket) => {
  const forwardedFor = socket.handshake.headers?.['x-forwarded-for'];
  if (typeof forwardedFor === 'string' && forwardedFor.trim()) {
    return forwardedFor.split(',')[0].trim();
  }

  return socket.handshake.address || socket.conn?.remoteAddress || 'unknown';
};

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

const onAsync = (socket, handler) => async (payload = {}) => {
  try {
    await handler(payload);
  } catch (error) {
    socket.emit('errorMessage', {
      message: error.message || 'Socket operation failed',
      // Same machine-readable reason as the REST error body (e.g. OUT_OF_ARRIVAL_RADIUS, INVALID_OTP).
      ...(error?.details?.code ? { code: error.details.code, details: error.details } : {}),
    });
  }
};

export const configureTaxiSocketServer = async (httpServer) => {
  const io = new Server(httpServer, {
    cors: {
      origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(','),
      credentials: true,
    },
  });

  const redisAdapter = await createSocketAdapter();
  if (redisAdapter) {
    io.adapter(redisAdapter);
    console.log('[socket] redis adapter attached; broadcasts span all workers');
  } else {
    console.warn('[socket] no redis adapter; broadcasts stay inside this worker (run a single instance)');
  }

  attachSocketAuth(io);
  setSocketServer(io);
  setSupportChatServer(io);

  io.on('connection', async (socket) => {
    const identity = socket.auth;

    addSocketSubscriptions(socket, { role: identity.role, entityId: identity.sub });

    socket.join(getSupportParticipantRoom(identity.role, identity.sub));
    socket.join(getSupportRoleRoom(identity.role));

    if (identity.role === 'driver') {
      // Not awaited: every handler below must be registered in this same tick. Awaiting a DB write here
      // dropped whatever the app sent right after connecting (e.g. acceptRide from a tapped push).
      Driver.updateOne({ _id: identity.sub }, { socketId: socket.id }).catch((error) => {
        console.error('Failed to save driver socket id', identity.sub, error?.message || error);
      });
      const previousDriverState = driverLocationState.get(identity.sub) || {};
      driverLocationState.set(identity.sub, {
        ...previousDriverState,
        socketId: socket.id,
      });
      notifyLateAvailableDriver(identity.sub).catch((error) => {
        console.error('Failed to notify late-available driver on socket connect', error);
      });
      // A request emitted while this socket was down is re-sent now.
      emitOpenRideOffersToDriver(identity.sub).catch((error) => {
        console.error('Failed to re-send open ride offers on socket connect', error);
      });
    }

    socket.on('chat:join', ({ conversationKey }) => {
      if (conversationKey) {
        const parsed = parseSupportConversationKey(conversationKey);

        if (parsed) {
          for (const key of parsed.keys) {
            socket.join(getSupportRoom(key));
          }
          return;
        }

        socket.join(getSupportRoom(conversationKey));
      }
    });

    socket.on(
      'chat:send',
      onAsync(socket, async ({ message, receiverRole, receiverId, conversationKey }) => {
        let nextReceiverRole = receiverRole;
        let nextReceiverId = receiverId;

        if (identity.role === 'admin' && (!nextReceiverRole || !nextReceiverId) && conversationKey) {
          const parsed = parseSupportConversationKey(conversationKey);
          nextReceiverRole = parsed?.peerRole;
          nextReceiverId = parsed?.peerId;
        }

        const savedMessage = await createSupportMessage({
          senderRole: identity.role,
          senderId: identity.sub,
          receiverRole: nextReceiverRole,
          receiverId: nextReceiverId,
          conversationKey,
          message,
        });

        broadcastSupportMessage(savedMessage);
      }),
    );

    socket.on(
      'chat:read',
      onAsync(socket, async ({ conversationKey }) => {
        if (!conversationKey) {
          return;
        }

        await markSupportMessagesAsRead({
          role: identity.role,
          id: identity.sub,
          conversationKey,
        });
      }),
    );

    socket.on(
      'joinRide',
      onAsync(socket, async ({ rideId }) => {
        if (!rideId) {
          return;
        }

        await authorizeRideRoomAccess({ socket, rideId });
        joinRideRoom(socket, rideId);
      }),
    );

    registerRideSocketHandlers({ io, socket, onAsync });

    socket.on(
      'locationUpdate',
      onAsync(socket, async ({ coordinates, heading }) => {
        if (identity.role !== 'driver') {
          return;
        }

        // Drivers push fresh GPS coordinates every few seconds so matching stays accurate.
        const normalizedCoords = normalizePoint(coordinates, 'coordinates');
        const now = Date.now();
        const previousDriverState = driverLocationState.get(identity.sub) || {};
        const distanceFromPrevious = Array.isArray(previousDriverState.coordinates)
          ? getDistanceMeters(previousDriverState.coordinates, normalizedCoords)
          : Number.POSITIVE_INFINITY;
        const timeSincePreviousWrite = now - Number(previousDriverState.updatedAt || 0);
        const shouldRefreshZone = !previousDriverState.zoneId ||
          distanceFromPrevious >= DRIVER_ZONE_REFRESH_MIN_DISTANCE_METERS ||
          now - Number(previousDriverState.zoneResolvedAt || 0) >= DRIVER_ZONE_REFRESH_MAX_INTERVAL_MS;
        const zone = shouldRefreshZone
          ? await findZoneByPickup(normalizedCoords)
          : (previousDriverState.zoneId ? { _id: previousDriverState.zoneId } : null);
        const nextZoneId = zone?._id ? String(zone._id) : null;
        const shouldWriteDriverState = !Array.isArray(previousDriverState.coordinates) ||
          distanceFromPrevious >= DRIVER_LOCATION_WRITE_MIN_DISTANCE_METERS ||
          timeSincePreviousWrite >= DRIVER_LOCATION_WRITE_MAX_INTERVAL_MS ||
          previousDriverState.socketId !== socket.id ||
          String(previousDriverState.zoneId || '') !== String(nextZoneId || '');

        if (shouldWriteDriverState) {
          // updateOne, not findByIdAndUpdate: nothing reads the result, and
          // findAndModify would also fetch and return the document on every
          // GPS tick -- the hottest write in the system.
          await Driver.updateOne({ _id: identity.sub }, {
            socketId: socket.id,
            location: toPoint(normalizedCoords, 'coordinates'),
            zoneId: zone?._id || null,
            // heartbeat: an online session only counts as active time while the app keeps reporting
            'incentiveTracking.lastSeenAt': new Date(),
            ...(Number.isFinite(Number(heading)) && heading !== null && heading !== ''
              ? { heading: ((Number(heading) % 360) + 360) % 360 }
              : {}),
          });
        }

        driverLocationState.set(identity.sub, {
          coordinates: normalizedCoords,
          updatedAt: shouldWriteDriverState ? now : Number(previousDriverState.updatedAt || 0),
          zoneId: nextZoneId,
          zoneResolvedAt: shouldRefreshZone ? now : Number(previousDriverState.zoneResolvedAt || 0),
          socketId: socket.id,
        });
        notifyLateAvailableDriver(identity.sub).catch((error) => {
          console.error('Failed to notify late-available driver on location update', error);
        });
      }),
    );

    socket.on(
      'requestRide',
      onAsync(socket, async ({ pickup, drop, fare, estimatedDistanceMeters, estimatedDurationMinutes, vehicleTypeId, vehicleIconType, paymentMethod, serviceType, intercity }) => {
        if (identity.role !== 'user') {
          return;
        }

        const rateLimitOutcome = await consumeScopedRateLimit({
          scope: 'ride_create_socket',
          max: 10,
          windowMs: 10 * 60 * 1000,
          mode: 'auth_or_ip',
          parts: [identity.sub || `ip:${getSocketClientIp(socket)}`],
        });
        if (!rateLimitOutcome.allowed) {
          socket.emit('errorMessage', {
            message: 'Too many ride requests. Please try again later.',
          });
          return;
        }

        // Ride creation and dispatch share the same service path as the REST controller.
        const ride = await createRideRecord({
          userId: identity.sub,
          pickupCoords: normalizePoint(pickup, 'pickup'),
          dropCoords: normalizePoint(drop, 'drop'),
          fare: Number(fare || 0),
          estimatedDistanceMeters: Number(estimatedDistanceMeters || 0),
          estimatedDurationMinutes: Number(estimatedDurationMinutes || 0),
          vehicleTypeId,
          vehicleIconType,
          paymentMethod,
          serviceType,
          intercity,
        });

        joinRideRoom(socket, ride._id);
        await startDispatchFlow(ride);

        socket.emit('rideCreated', {
          rideId: String(ride._id),
          room: getRideRoom(ride._id),
          status: ride.status,
        });

        socket.emit(SOCKET_EVENTS.RIDE_JOINED, {
          rideId: String(ride._id),
          room: getRideRoom(ride._id),
        });
      }),
    );

    // Accept: the driver hears back as soon as the accept is committed (`rideAccepted`, and the optional ack
    // callback); the rider and the other drivers are told in the background. A failed accept answers with
    // `rideAcceptFailed { rideId, reason, code }` (plus the generic `errorMessage` older builds listen to).
    socket.on('acceptRide', async (payload = {}, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const { rideId, selfieUrl } = payload || {};
      if (identity.role !== 'driver' || !rideId) {
        reply({ ok: false, code: 'NOT_ALLOWED' });
        return;
      }

      let ride;
      try {
        // Selfie is optional during rollout so drivers on the old app build can still
        // accept rides. Once all drivers are on the new build, reject a missing/invalid
        // URL instead of passing an empty string through.
        const safeSelfieUrl = String(selfieUrl || '').trim();
        if (safeSelfieUrl && !/^https:\/\//i.test(safeSelfieUrl)) {
          throw new ApiError(400, 'Selfie image URL is invalid', { code: 'INVALID_SELFIE_URL' });
        }

        // First successful transaction wins; later accepts are rejected by the service layer.
        ride = await acceptRideAssignment({ rideId, driverId: identity.sub, selfieUrl: safeSelfieUrl });
      } catch (error) {
        const statusCode = Number(error?.statusCode || 500);
        const code = error?.details?.code
          || (statusCode === 409 || statusCode === 404 ? 'RIDE_NOT_AVAILABLE'
            : statusCode === 403 ? 'NOT_ALLOWED'
              : statusCode === 400 ? 'INVALID_REQUEST'
                : 'ACCEPT_FAILED');
        const failure = { rideId: String(rideId), reason: error?.message || 'Could not accept the ride', code };
        socket.emit('rideAcceptFailed', failure);
        socket.emit('errorMessage', { message: failure.reason, code });
        reply({ ok: false, ...failure });
        return;
      }

      joinRideRoom(socket, ride._id);
      const acceptedPayload = {
        rideId: String(ride._id),
        room: getRideRoom(ride._id),
        status: ride.status,
        liveStatus: ride.liveStatus,
        scheduledAt: ride.scheduledAt || null,
        scheduledLiveAt: ride.scheduledLiveAt || null,
        acceptedAt: ride.acceptedAt,
        acceptSelfieRequired: !ride.acceptSelfie?.imageUrl && !(ride.scheduledAt && !ride.scheduledLiveAt),
      };
      reply({ ok: true, ...acceptedPayload });
      socket.emit('rideAccepted', acceptedPayload);
      socket.emit(SOCKET_EVENTS.RIDE_STATE, acceptedPayload);
      socket.emit(SOCKET_EVENTS.RIDE_JOINED, {
        rideId: String(ride._id),
        room: getRideRoom(ride._id),
      });

      notifyRideAccepted(ride).catch((error) => {
        console.error('Failed to notify the rider about an accepted ride', String(ride._id), error?.message || error);
      });
    });

    socket.on(SOCKET_EVENTS.RIDE_SCHEDULED_GO_LIVE, async (payload = {}, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const { rideId, selfieUrl } = payload || {};
      if (identity.role !== 'driver' || !rideId) {
        reply({ ok: false, code: 'NOT_ALLOWED' });
        return;
      }
      try {
        const safeSelfieUrl = String(selfieUrl || '').trim();
        const ride = await goLiveScheduledRide({ rideId, driverId: identity.sub, selfieUrl: safeSelfieUrl });
        joinRideRoom(socket, ride._id);
        await notifyScheduledRideStarted(ride);
        reply({
          ok: true,
          rideId: String(ride._id),
          room: getRideRoom(ride._id),
          status: ride.status,
          liveStatus: ride.liveStatus,
          scheduledAt: ride.scheduledAt || null,
          scheduledLiveAt: ride.scheduledLiveAt || null,
        });
      } catch (error) {
        const message = error?.message || 'Could not start scheduled ride';
        socket.emit('errorMessage', { message, code: 'SCHEDULED_GO_LIVE_FAILED' });
        reply({ ok: false, reason: message });
      }
    });

    socket.on(
      'submitRideBid',
      onAsync(socket, async ({ rideId, bidFare }) => {
        if (identity.role !== 'driver' || !rideId) {
          return;
        }

        const result = await submitRideBid({
          rideId,
          driverId: identity.sub,
          bidFare,
        });

        socket.emit('rideBidSubmitted', {
          rideId: String(rideId),
          bid: result.bid,
        });

        await notifyRideBidUpdated(result);
      }),
    );

    socket.on('rejectRide', ({ rideId }) => {
      if (identity.role !== 'driver' || !rideId) {
        return;
      }

      markDriverRejectedFromDispatch(rideId, identity.sub).catch((error) => {
        console.error('Failed to mark driver rejection from dispatch', error);
      });
      socket.to(getRideRoom(rideId)).emit('driverRejectedRide', {
        rideId,
        driverId: identity.sub,
      });
    });

    socket.on('disconnect', async () => {
      if (identity.role === 'driver') {
        clearDriverRoute(identity.sub);
        // Drop the throttle state rather than parking it under a null socketId:
        // nothing ever removed those entries, so the map grew by one per driver
        // that ever connected and never shrank. Keeping it bought nothing either
        // -- a reconnecting driver gets a new socket id, which forces a write on
        // the next fix regardless.
        driverLocationState.delete(identity.sub);
        await Driver.updateOne({ _id: identity.sub }, { socketId: null });
      }
    });
  });

  return io;
};
