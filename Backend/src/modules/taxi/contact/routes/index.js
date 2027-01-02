import { Router } from 'express';
import { contactRouter } from './contactRoutes.js';

export const contactModuleRouter = Router();

contactModuleRouter.use(contactRouter);
