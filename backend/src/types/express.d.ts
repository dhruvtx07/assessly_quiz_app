import { Role } from "@prisma/client";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      requestId?: string;
      validatedQuery?: Record<string, unknown>;
      validatedParams?: Record<string, string>;
    }
  }
}
