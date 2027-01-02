import { ApiError } from '../../../../utils/ApiError.js';
import { assertObjectId, emailAddress, optionalText, phoneNumber, referenceOf, requiredText, text } from '../../common/publicFormInput.js';
import {
  FRANCHISE_AGE_MAX,
  FRANCHISE_AGE_MIN,
  FRANCHISE_STATUSES,
  FRANCHISE_TEAM_MAX,
  FRANCHISE_TEAM_MIN,
  FranchiseApplication,
} from '../models/FranchiseApplication.js';

const parseMembers = (input) => {
  if (!Array.isArray(input) || input.length < FRANCHISE_TEAM_MIN || input.length > FRANCHISE_TEAM_MAX) {
    throw new ApiError(400, `A team must have ${FRANCHISE_TEAM_MIN} to ${FRANCHISE_TEAM_MAX} members`);
  }

  const members = input.map((member, index) => {
    const label = index === 0 ? 'Team leader' : `Member ${index + 1}`;
    const age = Number(text(member?.age));
    if (!Number.isInteger(age) || age < FRANCHISE_AGE_MIN || age > FRANCHISE_AGE_MAX) {
      throw new ApiError(400, `${label}: age must be between ${FRANCHISE_AGE_MIN} and ${FRANCHISE_AGE_MAX}`);
    }
    return {
      name: requiredText(member?.name, `${label}: name`),
      age,
      phone: phoneNumber(member?.phone, label),
    };
  });

  // the last 10 digits, so +91 98... and 98... count as the same number
  if (new Set(members.map((member) => member.phone.slice(-10))).size !== members.length) {
    throw new ApiError(400, 'Each team member needs their own phone number');
  }
  return members;
};

const serialize = (item) => ({
  id: String(item._id),
  reference: referenceOf(item._id),
  members: item.members.map(({ name, age, phone }) => ({ name, age, phone })),
  email: item.email,
  city: item.city,
  state: item.state,
  country: item.country,
  message: item.message || '',
  status: item.status,
  createdAt: item.createdAt,
});

// Public: the franchise form on the website
export const submitFranchiseApplication = async (req, res) => {
  const body = req.body || {};
  const members = parseMembers(body.members);
  const email = emailAddress(body.email);
  const message = optionalText(body.message, 'Message', 2000);

  const item = await FranchiseApplication.create({
    members,
    email,
    city: requiredText(body.city, 'City'),
    state: requiredText(body.state, 'State'),
    country: requiredText(body.country, 'Country'),
    message,
  });

  // Nothing personal is echoed back on the public route
  res.status(201).json({ success: true, data: { reference: referenceOf(item._id) } });
};

export const adminListFranchiseApplications = async (_req, res) => {
  const items = await FranchiseApplication.find().sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: { results: items.map(serialize) } });
};

export const adminUpdateFranchiseStatus = async (req, res) => {
  const status = text(req.body?.status);
  if (!FRANCHISE_STATUSES.includes(status)) {
    throw new ApiError(400, `Invalid status. Valid options: ${FRANCHISE_STATUSES.join(', ')}`);
  }
  assertObjectId(req.params.id, 'Franchise application');
  const item = await FranchiseApplication.findByIdAndUpdate(req.params.id, { status }, { returnDocument: 'after' }).lean();
  if (!item) throw new ApiError(404, 'Franchise application not found');
  res.json({ success: true, data: serialize(item) });
};

export const adminDeleteFranchiseApplication = async (req, res) => {
  assertObjectId(req.params.id, 'Franchise application');
  const item = await FranchiseApplication.findByIdAndDelete(req.params.id);
  if (!item) throw new ApiError(404, 'Franchise application not found');
  res.json({ success: true, data: { deleted: true } });
};
