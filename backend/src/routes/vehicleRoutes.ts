import { Router } from 'express';
import * as vehicleController from '../controllers/vehicleController';
import { requireAuth } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { createVehicleSchema, updateVehicleSchema } from '../models/phase2Schemas';

const router = Router();

router.use(requireAuth);

router.get('/', vehicleController.listVehicles);
router.post('/', validateBody(createVehicleSchema), vehicleController.createVehicle);
router.patch('/:vehicleId', validateBody(updateVehicleSchema), vehicleController.updateVehicle);
router.delete('/:vehicleId', vehicleController.deleteVehicle);

export default router;
