import { ApiError } from '../../../../utils/ApiError.js';
import { assertObjectId, emailAddress, optionalText, phoneNumber, referenceOf, requiredText, text } from '../../common/publicFormInput.js';
import { DriverHireEnquiry, HIRE_MAX_DRIVERS, HIRE_STATUSES, HIRE_TYPES, HIRE_VEHICLES } from '../models/DriverHireEnquiry.js';

const LABEL = 'Driver enquiry';
const DAY_MS = 24 * 60 * 60 * 1000;

const oneOf = (value, options, label) => {
  const clean = text(value);
  if (!options.includes(clean)) throw new ApiError(400, `${label}: choose one of ${options.join(', ')}`);
  return clean;
};

const startDay = (value) => {
  const clean = text(value);
  const time = /^\d{4}-\d{2}-\d{2}$/.test(clean) ? Date.parse(`${clean}T00:00:00Z`) : NaN;
  // Date.parse rolls 31 February over to March, so compare it back with what was typed
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== clean) {
    throw new ApiError(400, 'Enter a valid start date');
  }
  // The visitor's "today" can be a day behind ours, so one day of slack
  if (time < Date.now() - 2 * DAY_MS) throw new ApiError(400, 'The start date has already passed');
  return clean;
};

const driverCount = (value) => {
  const count = Number(text(value));
  if (!Number.isInteger(count) || count < 1 || count > HIRE_MAX_DRIVERS) {
    throw new ApiError(400, `Number of drivers must be between 1 and ${HIRE_MAX_DRIVERS}`);
  }
  return count;
};

const serialize = (item) => ({
  id: String(item._id),
  reference: referenceOf(item._id),
  name: item.name,
  phone: item.phone,
  email: item.email || '',
  city: item.city,
  state: item.state,
  hireType: item.hireType,
  vehicle: item.vehicle,
  drivers: item.drivers,
  startDate: item.startDate,
  message: item.message || '',
  status: item.status,
  createdAt: item.createdAt,
});

// Public: the "Hire a driver" form on the website
export const submitDriverHireEnquiry = async (req, res) => {
  const body = req.body || {};
  const item = await DriverHireEnquiry.create({
    name: requiredText(body.name, 'Name'),
    phone: phoneNumber(body.phone, 'Phone'),
    email: text(body.email) ? emailAddress(body.email) : '',
    city: requiredText(body.city, 'City'),
    state: requiredText(body.state, 'State'),
    hireType: oneOf(body.hireType, HIRE_TYPES, 'Type of hire'),
    vehicle: oneOf(body.vehicle, HIRE_VEHICLES, 'Vehicle'),
    drivers: driverCount(body.drivers),
    startDate: startDay(body.startDate),
    message: optionalText(body.message, 'Message', 2000),
  });

  // Nothing personal is echoed back on the public route
  res.status(201).json({ success: true, data: { reference: referenceOf(item._id) } });
};

export const adminListDriverHireEnquiries = async (_req, res) => {
  const items = await DriverHireEnquiry.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: { results: items.map(serialize) } });
};

export const adminUpdateDriverHireStatus = async (req, res) => {
  const status = oneOf(req.body?.status, HIRE_STATUSES, 'Status');
  assertObjectId(req.params.id, LABEL);
  const item = await DriverHireEnquiry.findByIdAndUpdate(req.params.id, { status }, { returnDocument: 'after' }).lean();
  if (!item) throw new ApiError(404, `${LABEL} not found`);
  res.json({ success: true, data: serialize(item) });
};

export const adminDeleteDriverHireEnquiry = async (req, res) => {
  assertObjectId(req.params.id, LABEL);
  const item = await DriverHireEnquiry.findByIdAndDelete(req.params.id);
  if (!item) throw new ApiError(404, `${LABEL} not found`);
  res.json({ success: true, data: { deleted: true } });
};
