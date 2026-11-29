import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const EXPECTED_ANDROID_PACKAGE = 'com.bapasitaram.transporterp';

/**
 * Generates the official @capgo/capacitor-social-login MainActivity.java
 * implementation for Capacitor 8 Android so Google Sign-In authorization
 * intents are cleanly forwarded via ModifiedMainActivityForSocialLoginPlugin.
 */
export function buildSocialLoginMainActivityJava(packageName = EXPECTED_ANDROID_PACKAGE) {
  return `package ${packageName};

import android.content.Intent;
import android.util.Log;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (
            requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN &&
            requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX
        ) {
            Bridge bridge = getBridge();
            if (bridge == null) {
                Log.i("Google Activity Result", "Capacitor bridge is null");
                return;
            }
            PluginHandle pluginHandle = bridge.getPlugin("SocialLogin");
            if (pluginHandle == null) {
                Log.i("Google Activity Result", "SocialLogin plugin handle is null");
                return;
            }
            Plugin plugin = pluginHandle.getInstance();
            if (!(plugin instanceof SocialLoginPlugin)) {
                Log.i("Google Activity Result", "SocialLogin plugin instance is not SocialLoginPlugin");
                return;
            }
            ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
        }
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
`;
}

/**
 * Idempotently patches a Capacitor-generated MainActivity.java to implement
 * ModifiedMainActivityForSocialLoginPlugin while verifying its Android package.
 */
export function patchAndroidMainActivityJava(sourceJava, expectedPackage = EXPECTED_ANDROID_PACKAGE) {
  const pkgMatch = sourceJava.match(/^\s*package\s+([a-zA-Z0-9_.]+)\s*;/m);
  if (!pkgMatch) {
    throw new Error('MainActivity.java is missing a valid package declaration.');
  }
  const actualPackage = pkgMatch[1];
  if (actualPackage !== expectedPackage) {
    throw new Error(
      `MainActivity.java package mismatch: expected "${expectedPackage}", found "${actualPackage}".`
    );
  }

  if (
    sourceJava.includes('implements ModifiedMainActivityForSocialLoginPlugin') &&
    sourceJava.includes('handleGoogleLoginIntent(requestCode, data)') &&
    sourceJava.includes('IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin')
  ) {
    return sourceJava;
  }

  return buildSocialLoginMainActivityJava(actualPackage);
}

export function applyMainActivityPatchToAndroidProject(rootDir = ROOT_DIR) {
  const safeRoot = path.resolve(rootDir);
  const packageSegments = EXPECTED_ANDROID_PACKAGE.split('.');
  const mainActivityPath = path.resolve(
    safeRoot,
    'android',
    'app',
    'src',
    'main',
    'java',
    ...packageSegments,
    'MainActivity.java'
  );

  if (!mainActivityPath.startsWith(safeRoot + path.sep)) {
    throw new Error('Resolved Android MainActivity.java path escaped workspace boundary.');
  }

  if (!fs.existsSync(mainActivityPath)) {
    throw new Error(
      `Generated MainActivity.java not found at ${mainActivityPath}. Run "npx cap add android" first.`
    );
  }

  const currentJava = fs.readFileSync(mainActivityPath, 'utf8');
  const patchedJava = patchAndroidMainActivityJava(currentJava, EXPECTED_ANDROID_PACKAGE);

  if (patchedJava === currentJava) {
    return { updated: false, mainActivityPath };
  }

  fs.writeFileSync(mainActivityPath, patchedJava, 'utf8');
  return { updated: true, mainActivityPath };
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  const result = applyMainActivityPatchToAndroidProject(ROOT_DIR);
  console.log(
    result.updated
      ? `Updated Android MainActivity.java for SocialLoginPlugin: ${result.mainActivityPath}`
      : `Android MainActivity.java already configured for SocialLoginPlugin: ${result.mainActivityPath}`
  );
}
