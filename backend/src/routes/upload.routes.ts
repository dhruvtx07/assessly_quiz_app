import { Router, Request, Response } from "express";
import multer from "multer";
import path from "path";
import { randomUUID } from "crypto";
import { authenticate, requireRole } from "../middleware/auth.js";
import { ApiError, badRequest } from "../core/api-error.js";
import { ok } from "../core/response.js";
import env from "../config/env.js";
import { uploadRateLimiter } from "../middleware/rateLimit.js";

const router = Router();

/**
 * Store the file under an extension derived from the detected MIME type instead
 * of trusting the client filename. Some browsers/phones upload JPEGs as .jfif,
 * which Express then serves as application/octet-stream and the <img> preview
 * fails to render.
 */
const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext =
      EXTENSION_BY_MIME[file.mimetype] ??
      path.extname(file.originalname).toLowerCase() ??
      "";
    cb(null, `${randomUUID()}${ext}`);
  },
});

const fileFilter: multer.Options["fileFilter"] = (_req, file, cb) => {
  if (EXTENSION_BY_MIME[file.mimetype]) {
    cb(null, true);
  } else {
    cb(new ApiError(415, "UNSUPPORTED_FILE_TYPE", "Only image files (JPEG, PNG, GIF, WebP) are allowed"));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: env.UPLOAD_MAX_SIZE_MB * 1024 * 1024 },
});

router.post("/", uploadRateLimiter, authenticate, requireRole("TEACHER"), (req: Request, res: Response, next) => {
  upload.single("image")(req, res, (error: unknown) => {
    if (error) {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          next(
            new ApiError(
              413,
              "FILE_TOO_LARGE",
              `Image is too large. Maximum size is ${env.UPLOAD_MAX_SIZE_MB} MB.`,
            ),
          );
          return;
        }
        next(new ApiError(400, "UPLOAD_ERROR", error.message));
        return;
      }
      next(error);
      return;
    }

    if (!req.file) {
      next(badRequest("No file uploaded"));
      return;
    }
    return ok(req, res, { data: { url: `/uploads/${req.file.filename}` } });
  });
});

export default router;
