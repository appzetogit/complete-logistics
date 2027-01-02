// Shared checks for the forms on the public website (franchise, hire a driver).
import mongoose from 'mongoose';
import { ApiError } from '../../../utils/ApiError.js';

export const text = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');

export const requiredText = (value, label, max = 80) => {
  const clean = text(value);
  if (!clean) throw new ApiError(400, `${label} is required`);
  if (clean.length > max) throw new ApiError(400, `${label} is too long`);
  return clean;
};

export const optionalText = (value, label, max) => {
  const clean = text(value);
  if (clean.length > max) throw new ApiError(400, `${label} is too long`);
  return clean;
};

// Spaces, dashes and brackets are dropped; a leading + (country code) is kept.
export const phoneNumber = (value, label) => {
  const clean = text(value).replace(/[\s().-]/g, '');
  if (!/^\+?\d{8,15}$/.test(clean)) throw new ApiError(400, `${label}: enter a valid phone number`);
  return clean;
};

export const emailAddress = (value) => {
  const clean = requiredText(value, 'Email', 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new ApiError(400, 'Enter a valid email address');
  return clean;
};

// The short code the visitor is shown and the admin can search for
export const referenceOf = (id) => String(id).slice(-6).toUpperCase();

export const assertObjectId = (id, label) => {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, `${label} not found`);
};
