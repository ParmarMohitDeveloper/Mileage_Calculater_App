import { Router } from "express";
import {
  createMaintenanceLog,
  deleteMaintenanceLog,
  getMaintenanceLogs,
  updateMaintenanceLog,
} from "../controllers/maintenanceController";

const router = Router();

router.get("/", getMaintenanceLogs);
router.post("/", createMaintenanceLog);
router.put("/:id", updateMaintenanceLog);
router.delete("/:id", deleteMaintenanceLog);

export default router;
