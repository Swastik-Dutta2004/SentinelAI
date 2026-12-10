import type { AuthContext } from './auth.js';
import type { OrganizationContext } from './organization.js';

declare global {
  namespace Express {
    interface Request {
      /**
       * Set only by `requireAuth` after a valid Better Auth session has been
       * verified. Handlers must use this instead of client-supplied user IDs.
       */
      auth?: AuthContext;
      /**
       * Set only by `requireOrganizationMembership` after the authenticated
       * user's membership has been verified against the database.
       */
      organization?: OrganizationContext;
    }
  }
}

export {};
