/**
 * The two things the server needs from Google's own sign-in: a token to call a Google API as the service's
 * account, and a check that a call really comes from Cloud Tasks or Cloud Scheduler.
 *
 * On Cloud Run the service's account is found without any key. On a laptop it is whoever `gcloud auth
 * application-default login` signed in. Tests pass a fake.
 */
import { GoogleAuth, OAuth2Client } from "google-auth-library";

export interface GoogleIdentity {
  /** A short-lived token for Google APIs, as the service's own account. */
  accessToken(): Promise<string>;
  /** Checks a Google-signed identity token and returns who it is for. Throws when it is not valid. */
  verifyIdToken(token: string, audience: string): Promise<{ email: string | null; emailVerified: boolean }>;
}

export function createGoogleIdentity(): GoogleIdentity {
  // Both are made on first use, so a server without Google credentials (development) starts fine.
  let auth: GoogleAuth | undefined;
  let verifier: OAuth2Client | undefined;
  return {
    accessToken: async () => {
      auth ??= new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
      const token = await auth.getAccessToken();
      if (!token) throw new Error("Google gave no access token.");
      return token;
    },
    verifyIdToken: async (token, audience) => {
      verifier ??= new OAuth2Client();
      const payload = (await verifier.verifyIdToken({ idToken: token, audience })).getPayload();
      return { email: payload?.email ?? null, emailVerified: payload?.email_verified === true };
    },
  };
}
