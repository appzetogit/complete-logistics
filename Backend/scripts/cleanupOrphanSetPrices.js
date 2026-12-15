// One-time cleanup: hard-delete orphaned Set Price rows (vehicle deleted, row left behind).
// These render with a blank vehicle name in the admin list. Safe: only ride-scope, non-package rows
// whose vehicle_type is null OR points to a vehicle that no longer exists. Package rows (which keep
// vehicles inside package_vehicle_prices and legitimately have a null top-level vehicle_type) are
// left untouched.
//
// Run once:  node scripts/cleanupOrphanSetPrices.js
// Dry run:   node scripts/cleanupOrphanSetPrices.js --dry

import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database.js';
import { SetPrice } from '../src/modules/taxi/admin/models/SetPrice.js';
import { Vehicle } from '../src/modules/taxi/admin/models/Vehicle.js';

const dryRun = process.argv.includes('--dry');

const run = async () => {
  await connectDatabase();

  const validIds = (await Vehicle.find({}, { _id: 1 }).lean()).map((v) => v._id);

  // ride-scope, non-package rows with a missing/dangling vehicle
  const filter = {
    pricing_scope: 'ride',
    package_type_id: null,
    $or: [
      { vehicle_type: null },
      { vehicle_type: { $nin: validIds } },
    ],
  };

  const matched = await SetPrice.find(filter, { _id: 1, transport_type: 1, vehicle_type: 1 }).lean();
  console.log(`Matched ${matched.length} orphaned set-price rows:`);
  matched.forEach((r) => console.log(`  ${r._id}  transport=${r.transport_type}  vehicle=${r.vehicle_type}`));

  if (dryRun) {
    console.log('Dry run — nothing deleted.');
  } else {
    const res = await SetPrice.deleteMany(filter);
    console.log(`Deleted ${res.deletedCount} rows.`);
  }

  await mongoose.disconnect();
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
