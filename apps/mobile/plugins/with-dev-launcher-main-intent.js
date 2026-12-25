// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
//
// Since SDK 55, expo-dev-launcher starts the loaded app with `Intent(context, MainActivity)`,
// which has no action (DevLauncherController.createBasicAppIntent). Android keeps that intent
// for the task. When the process dies and the member returns, by a notification tap or from
// Recents, Android recreates MainActivity with it, and the launcher, which reopens the last
// bundle only for ACTION_MAIN, stays on its home screen. The Story 6.5 cold notification tap was
// red on every run after the SDK 55 merge for this reason (run 51693194113; last green
// 46840027264, on SDK 54, where the same intent carried ACTION_MAIN).
//
// This plugin gives such an intent ACTION_MAIN back before MainActivity.onCreate reads it. Only
// development clients have the launcher, so the plugin writes to development source sets alone:
// a provider entry in src/debug/AndroidManifest.xml and its class in src/debug. The
// minifiedDebuggable build type reads the same manifest (with-minified-debuggable), so it gets
// the class too. The Release build reads neither directory and does not change. The fix needs
// Android 10 (onActivityPreCreated), and React Native's debugOptimized build type, which no lane
// builds, does not get it.
//
// Delete this plugin once expo-dev-launcher sets the action itself; 58.1.1 and 59.0.4 do not.
const fs = require('node:fs')
const path = require('node:path')
const { withDangerousMod } = require('expo/config-plugins')

const CLASS = 'DevLauncherMainIntentProvider'
const DEBUG_MANIFEST = 'app/src/debug/AndroidManifest.xml'
const SOURCE_SETS = ['debug', 'minifiedDebuggable']
const APPLICATION = /^( *)<application\b([^>]*?)\s*\/>/m

const providerSource = (androidPackage) => `package ${androidPackage};

import android.app.Activity;
import android.app.Application;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;

/**
 * Written by apps/mobile/plugins/with-dev-launcher-main-intent.js, development builds only.
 * A provider starts before the first Activity, so no Application or Activity source changes.
 * onActivityPreCreated needs Android 10.
 */
public final class ${CLASS} extends ContentProvider
    implements Application.ActivityLifecycleCallbacks {
  @Override
  public boolean onCreate() {
    ((Application) getContext().getApplicationContext()).registerActivityLifecycleCallbacks(this);
    return true;
  }

  @Override
  public void onActivityPreCreated(Activity activity, Bundle state) {
    Intent intent = activity.getIntent();
    if (activity instanceof MainActivity && intent != null && intent.getAction() == null) {
      intent.setAction(Intent.ACTION_MAIN);
    }
  }

  @Override public void onActivityCreated(Activity activity, Bundle state) {}
  @Override public void onActivityStarted(Activity activity) {}
  @Override public void onActivityResumed(Activity activity) {}
  @Override public void onActivityPaused(Activity activity) {}
  @Override public void onActivityStopped(Activity activity) {}
  @Override public void onActivitySaveInstanceState(Activity activity, Bundle state) {}
  @Override public void onActivityDestroyed(Activity activity) {}

  @Override
  public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
    return null;
  }
  @Override public String getType(Uri uri) { return null; }
  @Override public Uri insert(Uri uri, ContentValues values) { return null; }
  @Override public int delete(Uri uri, String where, String[] args) { return 0; }
  @Override
  public int update(Uri uri, ContentValues values, String where, String[] args) {
    return 0;
  }
}
`

/** Adds the provider to the development manifest; a manifest that has it stays as it is. */
function addProvider(manifest) {
  if (manifest.includes(`android:name=".${CLASS}"`)) return manifest
  if (!APPLICATION.test(manifest))
    throw new Error('dev_launcher_main_intent_debug_application_missing')
  return manifest.replace(APPLICATION, (_match, indent, attributes) =>
    [
      `${indent}<application${attributes}>`,
      `${indent}    <provider`,
      `${indent}        android:name=".${CLASS}"`,
      `${indent}        android:authorities="\${applicationId}.dev-launcher-main-intent"`,
      `${indent}        android:exported="false" />`,
      `${indent}</application>`,
    ].join('\n')
  )
}

function withDevLauncherMainIntent(config) {
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const androidPackage = mod.android?.package
      if (!androidPackage) throw new Error('dev_launcher_main_intent_package_missing')
      const root = mod.modRequest.platformProjectRoot
      const manifest = path.join(root, DEBUG_MANIFEST)
      fs.writeFileSync(manifest, addProvider(fs.readFileSync(manifest, 'utf8')))
      for (const sourceSet of SOURCE_SETS) {
        const directory = path.join(
          root,
          'app/src',
          sourceSet,
          'java',
          ...androidPackage.split('.')
        )
        fs.mkdirSync(directory, { recursive: true })
        fs.writeFileSync(
          path.join(directory, `${CLASS}.java`),
          providerSource(androidPackage)
        )
      }
      return mod
    },
  ])
}

module.exports = withDevLauncherMainIntent
module.exports.addProvider = addProvider
