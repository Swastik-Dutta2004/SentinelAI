import type { AuthContext } from './auth.js';

declare global {
  namespace Express {
    interface Request {
      /**
       * Set only by `requireAuth` after a valid Better Auth session has been
       * verified. Handlers must use this instead of client-supplied user IDs.
       */
      auth?: AuthContext;
    }
  }
}

export {};
