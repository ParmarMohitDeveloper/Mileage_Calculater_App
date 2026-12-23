import { Router } from "express";
import { getBootstrapSnapshot } from "../controllers/syncController";

const router = Router();

router.get("/bootstrap", getBootstrapSnapshot);

export default router;
