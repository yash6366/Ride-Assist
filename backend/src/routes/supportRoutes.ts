import { Router } from 'express';
import * as supportController from '../controllers/supportController';
import { requireAuth } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { createSupportTicketSchema } from '../models/phase2Schemas';

const router = Router();

router.use(requireAuth);

router.get('/tickets', supportController.listMyTickets);
router.post('/tickets', validateBody(createSupportTicketSchema), supportController.createTicket);
router.get('/tickets/:ticketId', supportController.getMyTicket);

export default router;
