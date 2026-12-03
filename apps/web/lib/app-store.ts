import {
  AppStoreServerAPIClient,
  Environment,
  SignedDataVerifier,
} from "@apple/app-store-server-library";
import { getAppleRootCertificates } from "@/lib/apple-root-certs";

// apps/mobile/app.json -> expo.ios.bundleIdentifier / apps/mobile/eas.json -> submit.production.ios.ascAppId
export const BUNDLE_ID = "com.Sara.assetapp";
export const APP_APPLE_ID = 6785747999;

// Verifies Apple-signed payloads (notifications, transactions, renewal info).
// Null until APPLE_ROOT_CA_CERTS_BASE64 is configured.
export function verifierFor(environment: Environment): SignedDataVerifier | null {
  const rootCerts = getAppleRootCertificates();
  if (rootCerts.length === 0) return null;
  return new SignedDataVerifier(
    rootCerts,
    true,
    environment,
    BUNDLE_ID,
    environment === Environment.PRODUCTION ? APP_APPLE_ID : undefined
  );
}

// App Store Server API credentials: an In-App Purchase key from App Store
// Connect (Users and Access → Integrations → In-App Purchase). The private key
// is the .p8 file's contents — PEM with real or `\n`-escaped newlines, or the
// whole file base64-encoded.
function privateKey(): string | null {
  const raw = process.env.APP_STORE_API_PRIVATE_KEY?.trim();
  if (!raw) return null;
  if (raw.includes("BEGIN PRIVATE KEY")) return raw.replace(/\\n/g, "\n");
  const decoded = Buffer.from(raw, "base64").toString("utf8");
  return decoded.includes("BEGIN PRIVATE KEY") ? decoded : null;
}

// Null until APP_STORE_API_KEY_ID, APP_STORE_API_ISSUER_ID and
// APP_STORE_API_PRIVATE_KEY are all set.
export function apiClientFor(environment: Environment): AppStoreServerAPIClient | null {
  const keyId = process.env.APP_STORE_API_KEY_ID?.trim();
  const issuerId = process.env.APP_STORE_API_ISSUER_ID?.trim();
  const key = privateKey();
  if (!keyId || !issuerId || !key) return null;
  return new AppStoreServerAPIClient(key, keyId, issuerId, BUNDLE_ID, environment);
}
