import type { Role } from '@sahl/shared';

export type AuthContext = {
  userId: string;
  sessionId: string;
  role: Role;
  /** The role a preview session is looking through, null in a normal session. */
  previewRole?: Role | null;
  /** True when the preview may look but not write (owner and driver previews). */
  previewReadOnly?: boolean;
  /** True when an admin is looking through another person's account. */
  impersonating?: boolean;
  impersonatedUserId?: string | null;
  impersonatedById?: string | null;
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
