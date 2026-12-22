import { Router } from "express";
import {
  getFuelSettings,
  updateFuelSettings,
} from "../controllers/fuelSettingsController";

const router = Router();

router.get("/", getFuelSettings);
router.put("/", updateFuelSettings);

export default router;
