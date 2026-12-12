import { Router } from 'express';
import * as vehicleController from '../controllers/vehicleController';
import { requireAuth } from '../middleware/auth';
import { requireRegisteredDriver } from '../middleware/rbac';
import { validateBody } from '../middleware/validate';
import { createVehicleSchema, updateVehicleSchema } from '../models/phase2Schemas';

const router = Router();

router.use(requireAuth);

router.get('/', vehicleController.listVehicles);
router.post('/', requireRegisteredDriver, validateBody(createVehicleSchema), vehicleController.createVehicle);
router.patch('/:vehicleId', requireRegisteredDriver, validateBody(updateVehicleSchema), vehicleController.updateVehicle);
router.delete('/:vehicleId', requireRegisteredDriver, vehicleController.deleteVehicle);

export default router;
