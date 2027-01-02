import { createDefaultBusinessSettings } from '../admin/data/defaultBusinessSettings.js';
import { AdminBusinessSetting } from '../admin/models/AdminBusinessSetting.js';
import { getOrLoadCachedValue } from '../../../utils/cache.js';
import { parseDriverRadiusConfig } from './driverRadius.js';

const defaultTransportRideSettings = createDefaultBusinessSettings().transport_ride || {};
const defaultBidRideSettings = createDefaultBusinessSettings().bid_ride || {};
const defaultCustomizationSettings = createDefaultBusinessSettings().customization || {};
const SETTINGS_CACHE_TTL_MS = 30_000;

// Customization settings (incl. the round-trip rt_* rules). Cache key matches the admin PATCH
// invalidation ('cache:settings:customization'), so an admin change applies within the TTL.
export const getCustomizationSettings = async () => {
  return getOrLoadCachedValue(
    'cache:settings:customization',
    {
      ttlMs: SETTINGS_CACHE_TTL_MS,
      load: async () => {
        const businessSettings = await AdminBusinessSetting.findOne({ scope: 'default' })
          .select('customization')
          .lean();

        return {
          ...defaultCustomizationSettings,
          ...(businessSettings?.customization || {}),
        };
      },
    },
  );
};

const toPositiveNumber = (value, fallback) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) && numericValue > 0 ? numericValue : fallback;
};

export const getTransportRideSettings = async () => {
  return getOrLoadCachedValue(
    'cache:settings:transport_ride',
    {
      ttlMs: SETTINGS_CACHE_TTL_MS,
      load: async () => {
        const businessSettings = await AdminBusinessSetting.findOne({ scope: 'default' })
          .select('transport_ride')
          .lean();

        return {
          ...defaultTransportRideSettings,
          ...(businessSettings?.transport_ride || {}),
        };
      },
    },
  );
};

export const getBidRideSettings = async () => {
  return getOrLoadCachedValue(
    'cache:settings:bid_ride',
    {
      ttlMs: SETTINGS_CACHE_TTL_MS,
      load: async () => {
        const businessSettings = await AdminBusinessSetting.findOne({ scope: 'default' })
          .select('bid_ride')
          .lean();

        return {
          ...defaultBidRideSettings,
          ...(businessSettings?.bid_ride || {}),
        };
      },
    },
  );
};

export const resolveTransportDispatchConfig = async () => {
  const settings = await getTransportRideSettings();
  const driverSearchRadiusKm = toPositiveNumber(
    settings.driver_search_radius,
    toPositiveNumber(defaultTransportRideSettings.driver_search_radius, 5),
  );
  const retryWindowSeconds = toPositiveNumber(
    settings.trip_accept_reject_duration_for_driver,
    toPositiveNumber(defaultTransportRideSettings.trip_accept_reject_duration_for_driver, 15),
  );
  const maxSearchSeconds = toPositiveNumber(
    settings.maximum_time_for_find_drivers_for_regular_ride,
    toPositiveNumber(defaultTransportRideSettings.maximum_time_for_find_drivers_for_regular_ride, 300),
  );
  const openPoolEnabled = String(settings.open_pool_enabled ?? defaultTransportRideSettings.open_pool_enabled) === '1';
  const openPoolDurationMinutes = toPositiveNumber(
    settings.open_pool_duration_minutes,
    toPositiveNumber(defaultTransportRideSettings.open_pool_duration_minutes, 30),
  );
  // Ride-live window (open pool) is never shorter than the driver-find window, so the alert waves can
  // never outlive the ride even if the admin saved an inverted pair.
  const openPoolDurationMs = Math.max(
    Math.round(openPoolDurationMinutes * 60_000),
    Math.round(maxSearchSeconds * 1000),
  );

  return {
    settings,
    openPoolEnabled,
    openPoolDurationMs,
    dispatchType: String(settings.trip_dispatch_type || defaultTransportRideSettings.trip_dispatch_type) === '2'
      ? 'broadcast'
      : 'one_by_one',
    // hybrid radius: lets matching give each driver their own radius (OFF unless the Admin turned it on)
    driverRadius: parseDriverRadiusConfig(settings),
    baseDistanceMeters: Math.round(driverSearchRadiusKm * 1000),
    maxDistanceMeters: Math.round(driverSearchRadiusKm * 1000),
    retryWindowSeconds,
    retryDelayMs: Math.round(retryWindowSeconds * 1000),
    maxSearchSeconds,
    maxAttempts: Math.max(1, Math.ceil(maxSearchSeconds / retryWindowSeconds)),
  };
};
