import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const EXPECTED_FIREBASE_PROJECT_ID = 'project-bb532c5d-caa8-4900-a11';
export const EXPECTED_ANDROID_PACKAGE_NAME = 'com.bapasitaram.transporterp';

export function normalizeSha1Hex(sha1) {
  return String(sha1 || '')
    .replace(/[^0-9a-fA-F]/g, '')
    .toLowerCase();
}

export function formatSha1WithColons(sha1) {
  const clean = normalizeSha1Hex(sha1).toUpperCase();
  if (!clean || clean.length % 2 !== 0) return clean;
  return clean.match(/.{2}/g).join(':');
}

/**
 * Validates android/app/google-services.json against the existing ERP Firebase project,
 * Capacitor Android package ID, and (optionally) the compiled APK's signing SHA-1
 * without printing any API keys or sensitive values.
 */
export function validateGoogleServicesConfig(
  parsedJson,
  expected = {
    projectId: EXPECTED_FIREBASE_PROJECT_ID,
    packageName: EXPECTED_ANDROID_PACKAGE_NAME,
    webClientId: '',
    apkSha1: '',
  }
) {
  const errors = [];
  const warnings = [];

  if (!parsedJson || typeof parsedJson !== 'object') {
    return { valid: false, errors: ['google-services.json is not a valid JSON object.'], warnings };
  }

  const projectId = parsedJson.project_info?.project_id || '';
  if (projectId !== expected.projectId) {
    errors.push(
      `Firebase project_id mismatch: expected "${expected.projectId}", found "${projectId || 'missing'}".`
    );
  }

  const clients = Array.isArray(parsedJson.client) ? parsedJson.client : [];
  const matchedClient = clients.find(
    (c) => c?.client_info?.android_client_info?.package_name === expected.packageName
  );

  if (!matchedClient) {
    const foundPackages = clients
      .map((c) => c?.client_info?.android_client_info?.package_name)
      .filter(Boolean);
    errors.push(
      `Android package_name mismatch: expected "${expected.packageName}", found [${foundPackages.join(', ') || 'none'}].`
    );
  } else {
    const oauthClients = Array.isArray(matchedClient.oauth_client)
      ? matchedClient.oauth_client
      : [];
    const androidOAuthClients = oauthClients.filter((o) => o?.client_type === 1);
    const webOAuthClients = oauthClients.filter((o) => o?.client_type === 3);

    if (androidOAuthClients.length === 0) {
      warnings.push(
        'No Android SHA-1 OAuth client (client_type=1) found in google-services.json. Add the Debug/Release SHA-1 fingerprint in Firebase Console and re-download google-services.json.'
      );
    } else if (expected.apkSha1) {
      const normalizedApkSha1 = normalizeSha1Hex(expected.apkSha1);
      const registeredHashes = androidOAuthClients
        .map((o) => normalizeSha1Hex(o?.android_info?.certificate_hash))
        .filter(Boolean);
      if (normalizedApkSha1 && !registeredHashes.includes(normalizedApkSha1)) {
        warnings.push(
          `Compiled APK SHA-1 (${formatSha1WithColons(normalizedApkSha1)}) is NOT registered in google-services.json (${registeredHashes.length} registered SHA-1 hash(es)). Register this exact SHA-1 in Firebase Console for ${expected.packageName} and update ANDROID_GOOGLE_SERVICES_JSON_B64, or configure ANDROID_DEBUG_KEYSTORE_B64 so every GitHub Actions build uses the same stable SHA-1.`
        );
      }
    }

    if (webOAuthClients.length === 0) {
      warnings.push(
        'No Web OAuth client (client_type=3) found in google-services.json. Verify Google Sign-In is enabled under Authentication -> Sign-in method.'
      );
    } else if (
      expected.webClientId &&
      !webOAuthClients.some((o) => o?.client_id === expected.webClientId)
    ) {
      warnings.push(
        'Web OAuth client_id in google-services.json differs from oAuthClientId in firebase-applet-config.json.'
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function verifyGoogleServicesFile(rootDir = ROOT_DIR, options = {}) {
  const safeRoot = path.resolve(rootDir);
  const googleServicesPath = path.resolve(safeRoot, 'android', 'app', 'google-services.json');
  const webConfigPath = path.resolve(safeRoot, 'firebase-applet-config.json');

  if (
    !googleServicesPath.startsWith(safeRoot + path.sep) ||
    !webConfigPath.startsWith(safeRoot + path.sep)
  ) {
    throw new Error('Resolved Firebase config path escaped workspace boundary.');
  }

  if (!fs.existsSync(googleServicesPath)) {
    return {
      present: false,
      valid: true,
      errors: [],
      warnings: ['android/app/google-services.json is not present in this build.'],
    };
  }

  let webClientId = '';
  if (fs.existsSync(webConfigPath)) {
    const webConfig = JSON.parse(fs.readFileSync(webConfigPath, 'utf8'));
    webClientId = webConfig.oAuthClientId || '';
  }

  const parsed = JSON.parse(fs.readFileSync(googleServicesPath, 'utf8'));
  const result = validateGoogleServicesConfig(parsed, {
    projectId: EXPECTED_FIREBASE_PROJECT_ID,
    packageName: EXPECTED_ANDROID_PACKAGE_NAME,
    webClientId,
    apkSha1: options.apkSha1 || '',
  });

  return {
    present: true,
    ...result,
  };
}

function parseCliApkSha1(argv) {
  const flagIndex = argv.indexOf('--apk-sha1');
  if (flagIndex !== -1 && argv[flagIndex + 1]) {
    return argv[flagIndex + 1];
  }
  return process.env.APK_SIGNING_SHA1 || '';
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  const apkSha1 = parseCliApkSha1(process.argv.slice(2));
  const check = verifyGoogleServicesFile(ROOT_DIR, { apkSha1 });
  if (!check.present) {
    console.log(check.warnings[0]);
    process.exit(0);
  }
  for (const warn of check.warnings) {
    console.warn(`WARNING: ${warn}`);
  }
  if (!check.valid) {
    for (const err of check.errors) {
      console.error(`ERROR: ${err}`);
    }
    process.exit(1);
  }
  console.log(
    apkSha1 && check.warnings.length === 0
      ? `Verified android/app/google-services.json matches Firebase project ${EXPECTED_FIREBASE_PROJECT_ID}, package ${EXPECTED_ANDROID_PACKAGE_NAME}, and compiled APK SHA-1 (${formatSha1WithColons(apkSha1)}).`
      : `Verified android/app/google-services.json matches Firebase project ${EXPECTED_FIREBASE_PROJECT_ID} and package ${EXPECTED_ANDROID_PACKAGE_NAME}.`
  );
}
