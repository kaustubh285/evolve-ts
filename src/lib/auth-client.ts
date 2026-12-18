import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// The login page handles the two-factor step itself (signIn.email returns
// { twoFactorRedirect: true }), so no redirect option here.
export const authClient = createAuthClient({ plugins: [twoFactorClient()] });
