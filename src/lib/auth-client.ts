import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// The login page handles the two-factor step itself (signIn.email returns
// { twoFactorRedirect: true }), so no redirect option here.
// oauthProviderClient: on pages Better Auth's OAuth server sent the browser to (login,
// consent), it adds that signed request to every POST, so the flow carries on (T3b).
export const authClient = createAuthClient({
  plugins: [twoFactorClient(), oauthProviderClient()],
});
