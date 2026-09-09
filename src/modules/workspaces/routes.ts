import { Router } from "express";
import { requireAuth } from "../auth";
import { postCreateWorkspace, postSwitchWorkspace } from "./controller";

export const workspacesRouter = Router();

workspacesRouter.post("/", requireAuth, postCreateWorkspace);
workspacesRouter.post("/:id/switch", requireAuth, postSwitchWorkspace);
