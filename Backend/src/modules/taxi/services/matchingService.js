import { ApiError } from '../../../utils/ApiError.js';
import { normalizePoint } from '../../../utils/geo.js';
import { DISPATCH_TOP_DRIVERS } from '../constants/index.js';
import { hasActiveCustomRadius } from './driverRadius.js';
import { Vehicle } from '../admin/models/Vehicle.js';
import { Driver } from '../driver/models/Driver.js';
import { Zone } from '../driver/models/Zone.js';
import { getDriverIdsBlockedByUpcomingScheduledRides } from './rideService.js';

const EARTH_RADIUS_METERS = 6371000;

const normalizeVehicleKey = (value = '') => String(value || '').trim().toLowerCase();

const normalizeVehicleKeys = (vehicles = []) => {
  const keys = vehicles.flatMap((vehicle) => [
    vehicle?.name,
    vehicle?.vehicle_type,
    vehicle?.icon_types,
    String(vehicle?.name || '').replace(/\s+/g, '_'),
    String(vehicle?.icon_types || '').replace(/\s+/g, '_'),
  ]);

  return [...new Set(keys.map(normalizeVehicleKey).filter(Boolean))];
};

const normalizeVehicleTypeIds = (vehicleTypeIds = [], vehicleTypeId = null) => {
  const values = Array.isArray(vehicleTypeIds) ? vehicleTypeIds : [vehicleTypeIds];

  if (vehicleTypeId) {
    values.push(vehicleTypeId);
  }

  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
};

// Driver service-category gate. `serviceCategory` is the ride's transport ('taxi' | 'delivery').
// Fail-open: a driver is eligible when their serviceCategories explicitly include the needed
// category, OR when they carry no explicit taxi/delivery marker at all (empty/missing/legacy such
// as ['outstation']). This keeps un-migrated drivers dispatchable while letting the admin narrow a
// configured driver (e.g. ['taxi']) out of the other service.
const buildServiceCategoryGate = (serviceCategory) => {
  if (serviceCategory !== 'taxi' && serviceCategory !== 'delivery') return null;
  return {
    $or: [
      { serviceCategories: serviceCategory },
      { serviceCategories: { $nin: ['taxi', 'delivery'] } },
    ],
  };
};

const buildDriverMatchFilters = ({ zoneId, serviceLocationId, vehicleTypeId, vehicleTypeIds, vehicleTypeKeys, serviceCategory }) => {
  const normalizedVehicleTypeIds = normalizeVehicleTypeIds(vehicleTypeIds, vehicleTypeId);
  const normalizedVehicleTypeKeys = Array.isArray(vehicleTypeKeys)
    ? [...new Set(vehicleTypeKeys.map(normalizeVehicleKey).filter(Boolean))]
    : [];
  const vehicleTypeClauses = normalizedVehicleTypeIds.length
    ? [{ vehicleTypeId: { $in: normalizedVehicleTypeIds } }]
    : [
        ...(normalizedVehicleTypeKeys.length
          ? [
              { vehicleType: { $in: normalizedVehicleTypeKeys } },
              { vehicleIconType: { $in: normalizedVehicleTypeKeys } },
            ]
          : []),
      ];
  const vehicleTypeFilter =
    vehicleTypeClauses.length > 1
      ? { $or: vehicleTypeClauses }
      : vehicleTypeClauses[0] || {};

  return {
    isOnline: true,
    isOnRide: false,
    // Admin-suspended drivers get no offers.
    isSuspended: { $ne: true },
    // Drivers blocked for cancelling too many accepted rides get no offers.
    $nor: [{ 'cancelTracking.blockedUntil': { $gt: new Date() } }],
    $or: [
      { owner_id: { $ne: null } },
      { 'wallet.isBlocked': { $ne: true } },
    ],
    ...(zoneId ? { zoneId } : {}),
    ...(serviceLocationId ? { service_location_id: serviceLocationId } : {}),
    ...(buildServiceCategoryGate(serviceCategory) ? { $and: [buildServiceCategoryGate(serviceCategory)] } : {}),
    ...vehicleTypeFilter,
  };
};

const buildZoneIntersectionQuery = (coordinates) => ({
  active: { $ne: false },
  status: { $ne: 'inactive' },
  geometry: {
    $geoIntersects: {
      $geometry: {
        type: 'Point',
        coordinates,
      },
    },
  },
});

export const findZoneByPickup = async (pickupCoords, options = {}) => {
  const coordinates = normalizePoint(pickupCoords, 'pickupCoords');
  const normalizedServiceLocationId = String(options?.serviceLocationId || '').trim();

  if (normalizedServiceLocationId) {
    const preferredZone = await Zone.findOne({
      ...buildZoneIntersectionQuery(coordinates),
      service_location_id: normalizedServiceLocationId,
    }).sort({ updatedAt: -1, createdAt: -1 });

    if (preferredZone) {
      return preferredZone;
    }
  }

  // Zones are authoritative for dispatch. If polygons overlap, prefer the newest active zone.
  return Zone.findOne(buildZoneIntersectionQuery(coordinates)).sort({ updatedAt: -1, createdAt: -1 });
};

const toLocalMeters = (origin, target) => {
  const [originLng, originLat] = origin;
  const [targetLng, targetLat] = target;
  const originLatRadians = (originLat * Math.PI) / 180;
  const metersPerDegreeLat = (Math.PI * EARTH_RADIUS_METERS) / 180;
  const metersPerDegreeLng = metersPerDegreeLat * Math.cos(originLatRadians);

  return {
    x: (targetLng - originLng) * metersPerDegreeLng,
    y: (targetLat - originLat) * metersPerDegreeLat,
  };
};

const getDistanceToSegmentMeters = (origin, segmentStart, segmentEnd) => {
  const start = toLocalMeters(origin, segmentStart);
  const end = toLocalMeters(origin, segmentEnd);
  const segmentX = end.x - start.x;
  const segmentY = end.y - start.y;
  const segmentLengthSquared = (segmentX * segmentX) + (segmentY * segmentY);

  if (segmentLengthSquared <= 0) {
    return Math.hypot(start.x, start.y);
  }

  const projection = Math.max(
    0,
    Math.min(1, -((start.x * segmentX) + (start.y * segmentY)) / segmentLengthSquared),
  );
  const closestX = start.x + (projection * segmentX);
  const closestY = start.y + (projection * segmentY);

  return Math.hypot(closestX, closestY);
};

const getZoneBoundaryCapMeters = (zone, pickupCoords) => {
  const ring = Array.isArray(zone?.geometry?.coordinates?.[0]) ? zone.geometry.coordinates[0] : [];

  if (ring.length < 3) {
    return null;
  }

  let shortestDistance = Number.POSITIVE_INFINITY;

  for (let index = 0; index < ring.length - 1; index += 1) {
    const segmentStart = normalizePoint(ring[index], `zone.geometry.coordinates[0][${index}]`);
    const segmentEnd = normalizePoint(ring[index + 1], `zone.geometry.coordinates[0][${index + 1}]`);
    const distanceMeters = getDistanceToSegmentMeters(pickupCoords, segmentStart, segmentEnd);

    if (Number.isFinite(distanceMeters) && distanceMeters < shortestDistance) {
      shortestDistance = distanceMeters;
    }
  }

  return Number.isFinite(shortestDistance) ? Math.max(0, Math.round(shortestDistance)) : null;
};

const getDistanceBetweenMeters = (origin, target) => {
  const [originLng, originLat] = origin;
  const [targetLng, targetLat] = target;

  const dLat = ((targetLat - originLat) * Math.PI) / 180;
  const dLng = ((targetLng - originLng) * Math.PI) / 180;
  const lat1 = (originLat * Math.PI) / 180;
  const lat2 = (targetLat * Math.PI) / 180;

  const a =
    (Math.sin(dLat / 2) ** 2) +
    (Math.cos(lat1) * Math.cos(lat2) * (Math.sin(dLng / 2) ** 2));

  return Math.round(2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

const getDriverMatchCoordinates = (driver = {}) => {
  const anchorCoordinates = Array.isArray(driver?.routeBooking?.anchorLocation?.coordinates)
    ? driver.routeBooking.anchorLocation.coordinates
    : [];

  if (driver?.routeBooking?.enabled && anchorCoordinates.length === 2) {
    return normalizePoint(anchorCoordinates, 'driver.routeBooking.anchorLocation.coordinates');
  }

  if (Array.isArray(driver?.location?.coordinates) && driver.location.coordinates.length === 2) {
    return normalizePoint(driver.location.coordinates, 'driver.location.coordinates');
  }

  return null;
};

const isPointInsidePolygonRing = (point, ring = []) => {
  if (!Array.isArray(ring) || ring.length < 3) {
    return false;
  }

  const [pointLng, pointLat] = point;
  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [lng1, lat1] = normalizePoint(ring[i], `zone.geometry.coordinates[0][${i}]`);
    const [lng2, lat2] = normalizePoint(ring[j], `zone.geometry.coordinates[0][${j}]`);
    const intersects =
      ((lat1 > pointLat) !== (lat2 > pointLat)) &&
      (pointLng < ((lng2 - lng1) * (pointLat - lat1)) / ((lat2 - lat1) || Number.EPSILON) + lng1);

    if (intersects) {
      inside = !inside;
    }
  }

  return inside;
};

const isDriverWithinMatchedZone = (driver, zone) => {
  if (!zone?._id) {
    return true;
  }

  const coordinates = getDriverMatchCoordinates(driver);
  if (!coordinates) {
    return false;
  }

  const ring = Array.isArray(zone?.geometry?.coordinates?.[0]) ? zone.geometry.coordinates[0] : [];
  if (!ring.length) {
    return String(driver?.zoneId || '') === String(zone._id);
  }

  return isPointInsidePolygonRing(coordinates, ring);
};

const filterDriversForMatchedZone = ({ drivers = [], zone = null, pickupCoords, maxDistance }) =>
  drivers.filter((driver) => {
    const coordinates = getDriverMatchCoordinates(driver);
    if (!coordinates) {
      return false;
    }

    if (!isDriverWithinMatchedZone(driver, zone)) {
      return false;
    }

    if (Number.isFinite(maxDistance) && maxDistance > 0) {
      return getDistanceBetweenMeters(pickupCoords, coordinates) <= maxDistance;
    }

    return true;
  });

const buildGeoNearFilter = (field, coordinates, maxDistance) => ({
  [field]: {
    $near: {
      $geometry: {
        type: 'Point',
        coordinates,
      },
      $maxDistance: maxDistance,
    },
  },
});

const getDispatchAnchorCoordinates = (driver = {}) => {
  const routeCoordinates = Array.isArray(driver?.routeBooking?.anchorLocation?.coordinates)
    ? driver.routeBooking.anchorLocation.coordinates
    : [];

  if (driver?.routeBooking?.enabled && routeCoordinates.length === 2) {
    return routeCoordinates;
  }

  return Array.isArray(driver?.location?.coordinates) ? driver.location.coordinates : [];
};

const sortDriversByDispatchAnchorDistance = (drivers = [], pickupCoords) =>
  [...drivers]
    .map((driver) => {
      const anchorCoordinates = getDispatchAnchorCoordinates(driver);
      return {
        driver,
        distanceMeters:
          anchorCoordinates.length === 2
            ? getDistanceBetweenMeters(pickupCoords, anchorCoordinates)
            : Number.POSITIVE_INFINITY,
      };
    })
    .sort((left, right) => left.distanceMeters - right.distanceMeters)
    .map(({ driver }) => driver);

const findDriversForZone = async ({
  zoneId,
  serviceLocationId,
  coordinates,
  effectiveMaxDistance,
  limit,
  normalizedVehicleTypeIds,
  vehicleTypeKeys,
  serviceCategory = null,
  strictZoneOnly = false,
}) => {
  const commonFilters = buildDriverMatchFilters({
    zoneId,
    serviceLocationId,
    vehicleTypeIds: normalizedVehicleTypeIds,
    vehicleTypeKeys,
    serviceCategory,
  });
  const selectedFields =
    'name phone socketId vehicleTypeId vehicleType vehicleIconType vehicleNumber vehicleColor vehicleMake vehicleModel rating location heading zoneId service_location_id isOnline isOnRide routeBooking serviceRadius isCustomRadius';

  const [liveLocationDrivers, routeBookingDrivers] = await Promise.all([
    Driver.find({
      ...commonFilters,
      'routeBooking.enabled': { $ne: true },
      ...(strictZoneOnly ? {} : buildGeoNearFilter('location', coordinates, effectiveMaxDistance)),
    })
      .limit(limit)
      .select(selectedFields),
    Driver.find({
      ...commonFilters,
      'routeBooking.enabled': true,
      'routeBooking.anchorLocation': { $ne: null },
      'routeBooking.anchorLocation.coordinates.1': { $exists: true },
      ...(strictZoneOnly ? {} : buildGeoNearFilter('routeBooking.anchorLocation', coordinates, effectiveMaxDistance)),
    })
      .limit(limit)
      .select(selectedFields),
  ]);

  return sortDriversByDispatchAnchorDistance(
    [...liveLocationDrivers, ...routeBookingDrivers].filter(
      (driver, index, items) => items.findIndex((item) => String(item._id) === String(driver._id)) === index,
    ),
    coordinates,
  ).slice(0, limit);
};

/*
 * Per-driver radius. The search itself uses one distance (the dispatch attempt radius), which stays the radius of every
 * driver without a custom radius. A driver whose own radius is in force (see driverRadius.js) is judged against that
 * radius instead: the search is widened to the largest allowed radius so such a driver can be found, and each driver is
 * then kept only when the pickup is inside their own radius. Nobody else's radius is touched.
 */
// upper bound on how many nearest drivers one search will look through while custom radii are in play
const MAX_RADIUS_CANDIDATES = 400;

const keepDriversInsideTheirRadius = ({ drivers, pickupCoords, defaultMaxDistance, driverRadius, limit }) => {
  if (!driverRadius?.allowCustomRadius) {
    return drivers;
  }

  return drivers
    .filter((driver) => {
      const coordinates = getDriverMatchCoordinates(driver);
      if (!coordinates) {
        return false;
      }

      const ownRadiusMeters = hasActiveCustomRadius(driver, driverRadius)
        ? Math.round(Number(driver.serviceRadius) * 1000)
        : defaultMaxDistance;

      return getDistanceBetweenMeters(pickupCoords, coordinates) <= ownRadiusMeters;
    })
    .slice(0, limit);
};

export const matchDrivers = async (pickupCoords, options = {}) => {
  const coordinates = normalizePoint(pickupCoords, 'pickupCoords');
  const {
    maxDistance = 3000,
    limit = DISPATCH_TOP_DRIVERS,
    driverRadius = null,
    vehicleTypeId,
    vehicleTypeIds,
    serviceLocationId = null,
    serviceCategory = null,
    allowCrossZoneFallback = true,
    strictZoneOnly = false,
  } = options;
  const normalizedVehicleTypeIds = normalizeVehicleTypeIds(vehicleTypeIds, vehicleTypeId);
  const allowedVehicles = normalizedVehicleTypeIds.length
    ? await Vehicle.find({ _id: { $in: normalizedVehicleTypeIds } }).select('name vehicle_type icon_types').lean()
    : [];
  const vehicleTypeKeys = normalizeVehicleKeys(allowedVehicles);

  const zone = await findZoneByPickup(coordinates, { serviceLocationId });
  const zoneBoundaryCapMeters = zone ? getZoneBoundaryCapMeters(zone, coordinates) : null;
  // The search radius is NOT capped to the pickup's distance from the zone edge: a pickup near a
  // border would otherwise search only a few hundred metres on every attempt, defeating the growing
  // radius and the cross-zone fallback. Zone membership is still enforced per driver
  // (isDriverWithinMatchedZone); the boundary distance is only reported.
  const effectiveMaxDistance = Math.max(1, Math.round(maxDistance));
  // with custom radii in play the candidates come from the widest radius a driver may have; over-fetch because some
  // of the nearest candidates are dropped below for being outside their own (smaller) radius
  const customRadiiActive = Boolean(driverRadius?.allowCustomRadius);
  const searchDistance = customRadiiActive
    ? Math.max(effectiveMaxDistance, Math.round(Number(driverRadius.maxRadius) * 1000))
    : effectiveMaxDistance;

  // The query returns the nearest candidates first, so with custom radii it is asked for more than needed and asked
  // again with a larger limit when every row came back and still too few drivers were inside their own radius.
  const collectDrivers = async ({ queryZoneId, filterZone }) => {
    let fetchLimit = customRadiiActive ? limit * 4 : limit;

    for (;;) {
      const found = await findDriversForZone({
        zoneId: queryZoneId,
        serviceLocationId,
        coordinates,
        effectiveMaxDistance: searchDistance,
        limit: fetchLimit,
        normalizedVehicleTypeIds,
        vehicleTypeKeys,
        serviceCategory,
        strictZoneOnly,
      });
      const inZone = filterDriversForMatchedZone({
        drivers: found,
        zone: filterZone,
        pickupCoords: coordinates,
        maxDistance: searchDistance,
      });
      const kept = keepDriversInsideTheirRadius({
        drivers: inZone,
        pickupCoords: coordinates,
        defaultMaxDistance: effectiveMaxDistance,
        driverRadius,
        limit,
      });
      const saturated = found.length >= fetchLimit;

      if (!customRadiiActive || kept.length >= limit || !saturated || fetchLimit >= MAX_RADIUS_CANDIDATES) {
        return kept;
      }

      fetchLimit = Math.min(fetchLimit * 4, MAX_RADIUS_CANDIDATES);
    }
  };

  let drivers = await collectDrivers({ queryZoneId: zone?._id || null, filterZone: zone });

  const blockedDriverIds = await getDriverIdsBlockedByUpcomingScheduledRides(
    drivers.map((driver) => String(driver?._id || '')),
  );
  drivers = drivers.filter((driver) => !blockedDriverIds.has(String(driver?._id || '')));

  if (allowCrossZoneFallback && drivers.length === 0 && zone?._id) {
    drivers = await collectDrivers({ queryZoneId: null, filterZone: null });

    const fallbackBlockedDriverIds = await getDriverIdsBlockedByUpcomingScheduledRides(
      drivers.map((driver) => String(driver?._id || '')),
    );
    drivers = drivers.filter((driver) => !fallbackBlockedDriverIds.has(String(driver?._id || '')));
  }

  return {
    zone,
    drivers,
    searchRadiusMeters: effectiveMaxDistance,
    zoneBoundaryCapMeters,
  };
};
