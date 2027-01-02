import mongoose from 'mongoose';

const contactMessageSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 30
    },
    subject: {
      type: String,
      trim: true,
      maxlength: 160
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000
    },
    status: {
      type: String,
      enum: ['new', 'read', 'resolved'],
      default: 'new',
      index: true
    }
  },
  { timestamps: true }
);

export const ContactMessage =
  mongoose.models.TaxiContactMessage ||
  mongoose.model('TaxiContactMessage', contactMessageSchema);
