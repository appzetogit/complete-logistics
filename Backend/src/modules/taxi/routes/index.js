import { Router } from 'express';
import { chatModuleRouter } from '../chat/routes/index.js';
import { adminModuleRouter } from '../admin/routes/index.js';
import { driverModuleRouter } from '../driver/routes/index.js';
import { supportModuleRouter } from '../support/routes/index.js';
import { userModuleRouter } from '../user/routes/index.js';
import { commonRouter } from '../common/routes/commonRoutes.js';
import { careerRouter } from '../career/routes/careerRoutes.js';
import { driverHireRouter } from '../driverHire/routes/driverHireRoutes.js';
import { franchiseRouter } from '../franchise/routes/franchiseRoutes.js';
import { contactModuleRouter } from '../contact/routes/index.js';
import { referralRouter } from '../referral/routes/referralRoutes.js';
import { cashfreePaymentRouter } from '../payments/routes/cashfreeRoutes.js';

export const taxiRouter = Router();

taxiRouter.use(chatModuleRouter);
taxiRouter.use(adminModuleRouter);
taxiRouter.use(userModuleRouter);
taxiRouter.use(driverModuleRouter);
taxiRouter.use(supportModuleRouter);
taxiRouter.use(commonRouter);
taxiRouter.use(careerRouter);
taxiRouter.use(franchiseRouter);
taxiRouter.use(driverHireRouter);
taxiRouter.use(contactModuleRouter);
taxiRouter.use(referralRouter);
taxiRouter.use(cashfreePaymentRouter);
