import { Router } from 'express';
import { asyncHandler } from '../../../../utils/asyncHandler.js';
import { authenticate } from '../../middlewares/authMiddleware.js';
import {
  submitContactMessage,
  adminListMessages,
  adminUpdateMessageStatus,
  adminDeleteMessage
} from '../controllers/contactController.js';

export const contactRouter = Router();

// Public route
contactRouter.post('/contact/messages', asyncHandler(submitContactMessage));

// Admin routes (requires admin authentication)
contactRouter.get('/admin/contact/messages', authenticate(['admin']), asyncHandler(adminListMessages));
contactRouter.patch('/admin/contact/messages/:id/status', authenticate(['admin']), asyncHandler(adminUpdateMessageStatus));
contactRouter.delete('/admin/contact/messages/:id', authenticate(['admin']), asyncHandler(adminDeleteMessage));
