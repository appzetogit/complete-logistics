import mongoose from 'mongoose';

// A franchise is applied for by a team of young people. The website form (rentol-global/franchise.js) shows the
// same limits, so change them in both places.
export const FRANCHISE_TEAM_MIN = 2;
export const FRANCHISE_TEAM_MAX = 6;
export const FRANCHISE_AGE_MIN = 22;
export const FRANCHISE_AGE_MAX = 35;
export const FRANCHISE_STATUSES = ['new', 'contacted', 'approved', 'rejected'];

const memberSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    age: { type: Number, required: true, min: FRANCHISE_AGE_MIN, max: FRANCHISE_AGE_MAX },
    phone: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const franchiseApplicationSchema = new mongoose.Schema(
  {
    // members[0] is the team leader, the person we contact
    members: {
      type: [memberSchema],
      validate: {
        validator: (list) => list.length >= FRANCHISE_TEAM_MIN && list.length <= FRANCHISE_TEAM_MAX,
        message: `A team must have ${FRANCHISE_TEAM_MIN} to ${FRANCHISE_TEAM_MAX} members`,
      },
    },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    country: { type: String, required: true, trim: true, maxlength: 80 },
    message: { type: String, trim: true, maxlength: 2000, default: '' },
    status: { type: String, enum: FRANCHISE_STATUSES, default: 'new', index: true },
  },
  { timestamps: true },
);

export const FranchiseApplication =
  mongoose.models.TaxiFranchiseApplication ||
  mongoose.model('TaxiFranchiseApplication', franchiseApplicationSchema);
