import mongoose from 'mongoose';

// The website form (rentol-global/hire.html) offers the same choices, so change them in both places.
export const HIRE_TYPES = ['One day', 'Outstation trip', 'Monthly', 'Permanent'];
export const HIRE_VEHICLES = ['Car', 'SUV or van', 'Auto', 'Truck', 'Bus', 'Other'];
export const HIRE_MAX_DRIVERS = 50;
export const HIRE_STATUSES = ['new', 'contacted', 'confirmed', 'closed'];

const driverHireEnquirySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    hireType: { type: String, required: true, enum: HIRE_TYPES },
    vehicle: { type: String, required: true, enum: HIRE_VEHICLES },
    drivers: { type: Number, required: true, min: 1, max: HIRE_MAX_DRIVERS },
    // A calendar day (YYYY-MM-DD), kept as text so it never shifts with the time zone
    startDate: { type: String, required: true },
    message: { type: String, trim: true, maxlength: 2000, default: '' },
    status: { type: String, enum: HIRE_STATUSES, default: 'new', index: true },
  },
  { timestamps: true },
);

export const DriverHireEnquiry =
  mongoose.models.TaxiDriverHireEnquiry ||
  mongoose.model('TaxiDriverHireEnquiry', driverHireEnquirySchema);
