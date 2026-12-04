import { Request, Response, NextFunction } from "express";
import * as shareService from "../services/share.service.js";
import { ok, created } from "../core/response.js";

export async function create(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const link = await shareService.createShareLink(req.user!.id, req.body.kind, req.body.id);
    return created(req, res, { data: link, message: "Share link created" });
  } catch (err) {
    next(err);
  }
}

export async function resolve(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = await shareService.resolveShareToken(req.params.token as string);
    return ok(req, res, { data: payload });
  } catch (err) {
    next(err);
  }
}
