import { Router, type IRouter } from "express";
import healthRouter from "./health";
import emuRouter from "./emu";

const router: IRouter = Router();

router.use(healthRouter);
router.use(emuRouter);

export default router;
