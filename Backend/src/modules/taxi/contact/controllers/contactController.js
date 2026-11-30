import { ApiError } from '../../../../utils/ApiError.js';
import { ContactMessage } from '../models/ContactMessage.js';

// --- Public Handler ---

// Submit a contact message from the public Contact page.
export const submitContactMessage = async (req, res) => {
  const { name, email, phone, subject, message, website } = req.body;

  // Honeypot: real users never fill this hidden field. Bots do.
  // Pretend success so the bot moves on, but store nothing.
  if (website) {
    return res.status(201).json({ success: true, data: { received: true } });
  }

  if (!name || !message) {
    throw new ApiError(400, 'Name and message are required');
  }

  if (!email && !phone) {
    throw new ApiError(400, 'Provide an email or a phone number so we can reach you');
  }

  const contactMessage = await ContactMessage.create({
    name,
    email: email || '',
    phone: phone || '',
    subject: subject || '',
    message,
    status: 'new'
  });

  res.status(201).json({
    success: true,
    data: {
      id: String(contactMessage._id),
      received: true,
      createdAt: contactMessage.createdAt
    }
  });
};

// --- Admin Handlers ---

// List all contact messages
export const adminListMessages = async (req, res) => {
  const messages = await ContactMessage.find().sort({ createdAt: -1 }).lean();
  res.json({
    success: true,
    data: {
      results: messages.map((m) => ({
        id: String(m._id),
        name: m.name,
        email: m.email,
        phone: m.phone,
        subject: m.subject,
        message: m.message,
        status: m.status,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt
      }))
    }
  });
};

// Update a message's status (new / read / resolved)
export const adminUpdateMessageStatus = async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  const validStatuses = ['new', 'read', 'resolved'];
  if (!status || !validStatuses.includes(status)) {
    throw new ApiError(400, `Invalid status. Valid options: ${validStatuses.join(', ')}`);
  }

  const message = await ContactMessage.findByIdAndUpdate(
    id,
    { status },
    { returnDocument: 'after' }
  );
  if (!message) {
    throw new ApiError(404, 'Contact message not found');
  }

  res.json({
    success: true,
    data: {
      id: String(message._id),
      status: message.status,
      updatedAt: message.updatedAt
    }
  });
};

// Delete a contact message
export const adminDeleteMessage = async (req, res) => {
  const { id } = req.params;
  const message = await ContactMessage.findByIdAndDelete(id);
  if (!message) {
    throw new ApiError(404, 'Contact message not found');
  }

  res.json({
    success: true,
    data: { deleted: true }
  });
};
