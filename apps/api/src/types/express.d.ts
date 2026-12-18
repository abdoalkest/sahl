import type { Role } from '@sahl/shared';

export type AuthContext = {
  userId: string;
  sessionId: string;
  role: Role;
  emailVerified: boolean;
  phoneVerified: boolean;
};

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
