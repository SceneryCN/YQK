#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
: "${ANDROID_HOME:?`ANDROID_HOME` must point to the Android SDK}"
JAVA=${JAVA_HOME:+$JAVA_HOME/bin/}
BUILD_TOOLS="$ANDROID_HOME/build-tools/${ANDROID_BUILD_TOOLS:-36.0.0}"
ANDROID_JAR="$ANDROID_HOME/platforms/android-${ANDROID_COMPILE_SDK:-35}/android.jar"
BUILD=.build
DIST=dist
KEYSTORE="$BUILD/debug.p12"
OUTPUT="$DIST/yiqikan-android.apk"

mkdir -p "$BUILD" "$DIST"
downloaded=$(bash dependencies.sh "$BUILD/dependencies")
dependencies=()
while IFS= read -r library; do
  dependencies+=("$library")
  case "$library" in */okhttp-jvm-*.jar) okhttp=$library ;; esac
done <<< "$downloaded"
dependency_classpath=$(IFS=:; printf '%s' "${dependencies[*]}")
WORK=$(mktemp -d "$BUILD/build.XXXXXXXX")
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/assets/viewer" "$WORK/classes"

for asset in watch.html watch.css settings.css watch.js appearance.js common.js rtc.js service-check.js native-socket.js stun-picker.js stun-presets.js style.css cinema-backdrop.jpg; do
  cp "../extension/$asset" "$WORK/assets/viewer/"
done
cp THIRD_PARTY_NOTICES.txt "$WORK/assets/"

"$BUILD_TOOLS/aapt2" compile --dir res -o "$WORK/res.zip"
"$BUILD_TOOLS/aapt2" link -I "$ANDROID_JAR" --manifest AndroidManifest.xml \
  -A "$WORK/assets" -o "$WORK/resources.apk" "$WORK/res.zip"
"${JAVA}javac" --release 17 -encoding UTF-8 -classpath "$ANDROID_JAR:$dependency_classpath" \
  -d "$WORK/classes" src/com/yiqikan/viewer/*.java
"${JAVA}jar" cf "$WORK/classes.jar" -C "$WORK/classes" .
"$BUILD_TOOLS/d8" --min-api 26 --lib "$ANDROID_JAR" --output "$WORK" "$WORK/classes.jar" "${dependencies[@]}"
# D8 emits classes only. OkHttp loads the public suffix list from the APK root.
suffix_list=okhttp3/internal/publicsuffix/PublicSuffixDatabase.list
unzip -q "$okhttp" "$suffix_list" -d "$WORK"
(cd "$WORK" && zip -q resources.apk classes*.dex "$suffix_list")
"$BUILD_TOOLS/zipalign" -f 4 "$WORK/resources.apk" "$WORK/unsigned.apk"

if [[ ! -f "$KEYSTORE" ]]; then
  "${JAVA}keytool" -genkeypair -keystore "$KEYSTORE" -storetype PKCS12 \
    -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -dname 'CN=Yiqikan Debug,O=Local Development,C=CN'
fi

"$BUILD_TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android \
  --out "$WORK/signed.apk" "$WORK/unsigned.apk"
"$BUILD_TOOLS/apksigner" verify "$WORK/signed.apk"
mv "$WORK/signed.apk" "$OUTPUT"
printf 'APK built at %s/%s\n' "$PWD" "$OUTPUT"
