import { Router } from "express";
import {
  completeReserve,
  createRefill,
  deleteFuelLog,
  getActiveFuelLog,
  getDashboard,
  getFuelLogs,
} from "../controllers/fuelLogsController";

const router = Router();

router.get("/", getFuelLogs);
router.get("/dashboard", getDashboard);
router.get("/active", getActiveFuelLog);
router.post("/refill", createRefill);
router.patch("/:id/reserve", completeReserve);
router.delete("/:id", deleteFuelLog);

export default router;
