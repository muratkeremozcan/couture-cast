#!/usr/bin/env bash
# Story 6.7: checks that builds carry the accessibility-focus module as they must.
#   android-app APK [MAP]  the app APK has the module class, Expo's module list and
#                          React Native's native library (libreactnative.so). MAP is
#                          the mapping.txt from the APK's R8 build.
#   android-test APK       the module's androidTest APK leaves every native library
#                          out (its build.gradle excludes them for that APK only)
#                          and still holds the instrumentation tests.
#   ios-app BINARY IOSDIR  the app binary carries the module's Swift class (its runtime
#                          name, which survives stripping) and the generated Expo
#                          modules provider registers it.
set -euo pipefail

dex_count() { unzip -p "$1" 'classes*.dex' | strings | grep -c -F "$2" || true; }
fail() {
  echo "::error::$*" >&2
  exit 1
}

class_descriptor() {
  local original=$1 mapping=$2 name=$1
  local removed="R8\$\$REMOVED\$\$CLASS\$\$"
  if [ -n "$mapping" ]; then
    name=$(awk -v original="$original" '
      /^[^[:space:]#]/ && $1 == original && $2 == "->" && NF == 3 && $3 ~ /:$/ {
        sub(/:$/, "", $3)
        print $3
      }
    ' "$mapping")
  fi
  [[ "$name" =~ ^[[:alnum:]_.$]+$ && "$name" != *"$removed"* ]] ||
    fail "missing, invalid, or removed R8 class mapping for $original"
  # Not ${name//./\/}: bash 3.2, the macOS /bin/bash, keeps that backslash in the result.
  printf 'L%s;' "$(tr . / <<< "$name")"
}

# Use DEX class definitions for mapped names. Short obfuscated names may also
# appear as part of an unrelated string or a type reference.
apk_class_descriptors() (
  local apk=$1 dexdump=${DEXDUMP:-} entries entry dex
  if [ -z "$dexdump" ]; then
    dexdump=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && node --input-type=module -e '
      import path from "node:path"
      import { findAapt2 } from "./scripts/lib/minified-debuggable-evidence.mjs"
      console.log(path.join(path.dirname(findAapt2()), "dexdump"))
    ')
  fi
  [ -x "$dexdump" ] || fail "Android build-tools dexdump is unavailable"
  entries=$(unzip -Z1 "$apk")
  dex=$(mktemp)
  trap 'rm -f "$dex"' EXIT
  while IFS= read -r entry; do
    [[ "$entry" =~ ^classes[0-9]*\.dex$ ]] || continue
    unzip -p "$apk" "$entry" > "$dex" || return
    "$dexdump" "$dex" | sed -n "s/^ *Class descriptor *: '\([^']*\)'$/\1/p" || return
  done <<< "$entries"
)

[ "$#" -ge 2 ] && [ -e "$2" ] || fail "${2:-the build} does not exist"

case "${1:-}" in
  android-app)
    apk=$2
    mapping=${3:-}
    [ "$#" -eq 2 ] || [ -s "$mapping" ] || fail "${mapping:-the R8 mapping} is missing or empty"
    module_class=$(class_descriptor 'expo.modules.accessibilityfocus.AccessibilityFocusModule' "$mapping")
    registry_class=$(class_descriptor 'expo.modules.ExpoModulesPackageList' "$mapping")
    if [ -n "$mapping" ]; then
      classes=$(apk_class_descriptors "$apk")
      module=$(grep -c -F -x -- "$module_class" <<< "$classes" || true)
      registry=$(grep -c -F -x -- "$registry_class" <<< "$classes" || true)
    else
      module=$(dex_count "$apk" "$module_class")
      registry=$(dex_count "$apk" "$registry_class")
    fi
    react=$(unzip -l "$apk" | grep -c -E 'lib/[^/]+/libreactnative\.so$' || true)
    echo "$apk: module class $module, package list $registry, libreactnative.so $react"
    [ "$module" -gt 0 ] || fail "$apk has no AccessibilityFocusModule class"
    [ "$registry" -gt 0 ] || fail "$apk has no ExpoModulesPackageList"
    [ "$react" -gt 0 ] || fail "$apk has no libreactnative.so: the module's native-library exclusion reached the app"
    ;;
  android-test)
    apk=$2
    libraries=$(unzip -l "$apk" | grep -c -E '\.so$' || true)
    tests=$(dex_count "$apk" 'Lexpo/modules/accessibilityfocus/AccessibilityFocusTalkBackTest;')
    echo "$apk: native libraries $libraries, TalkBack test class $tests"
    [ "$libraries" -eq 0 ] || fail "$apk carries $libraries native libraries"
    [ "$tests" -gt 0 ] || fail "$apk has no AccessibilityFocusTalkBackTest class"
    ;;
  ios-app)
    binary=$2
    ios=$3
    # Swift mangles the class, and a stripped release binary keeps no symbol for it,
    # so match the runtime class name the binary's metadata strings always carry.
    runtime=$(strings -a "$binary" | grep -c -F '_TtC18AccessibilityFocus24AccessibilityFocusModule' || true)
    provider=$(grep -rl --include=ExpoModulesProvider.swift -F 'AccessibilityFocusModule.self' "$ios" | head -1 || true)
    echo "$binary: runtime class name $runtime, provider ${provider:-none}"
    [ "$runtime" -gt 0 ] || fail "$binary has no _TtC18AccessibilityFocus24AccessibilityFocusModule class"
    [ -n "$provider" ] || fail "no ExpoModulesProvider.swift under $ios registers AccessibilityFocusModule.self"
    ;;
  *)
    echo "usage: $0 android-app APK [MAPPING] | android-test APK | ios-app BINARY IOSDIR" >&2
    exit 2
    ;;
esac
