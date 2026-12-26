#!/usr/bin/env bash
# dist/PartyGameFriends.html을 담아 방장용 앱을 만든다. 안드로이드 SDK만 있으면 되고, 따로 받는 것은 없다.
# 열쇠를 주지 않으면(KEYSTORE, KEYSTORE_PASS) 그때그때 새로 만들어 서명한다. 그러면 새로 깔 때 앞의 앱을 지워야 한다.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:?안드로이드 SDK가 있는 폴더를 ANDROID_HOME에 적어 주세요}" GAME=../dist/PartyGameFriends.html
[ -f "$GAME" ] || { echo '먼저 npm run build를 실행하세요'; exit 1; }
TOOLS="$(ls -d "$SDK"/build-tools/*/ | grep -E '/[0-9.]+/$' | sort -V | tail -1)" JAR="$(ls "$SDK"/platforms/android-*/android.jar | grep -E 'android-[0-9]+/' | sort -V | tail -1)"
VERSION="$(sed -n 's/.*"version": "\([^"]*\)".*/\1/p' ../package.json | head -1)"; IFS=. read -r A B C <<< "$VERSION"
echo "tools: $TOOLS / platform: $JAR / version: $VERSION"
OUT=build${CHECK:+-check} APK=PartyGameFriends${CHECK:+-check}.apk; rm -rf "$OUT"; mkdir -p "$OUT/assets" "$OUT/gen" "$OUT/classes" "$OUT/dex"; cp "$GAME" "$OUT/assets/index.html"
"$TOOLS/aapt2" compile --dir src/res -o "$OUT/res.zip"
"$TOOLS/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest src/AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 34 --version-code $((A * 10000 + B * 100 + C)) --version-name "$VERSION" ${CHECK:+--debug-mode} --java "$OUT/gen" -A "$OUT/assets" "$OUT/res.zip"
find src/java "$OUT/gen" -name '*.java' > "$OUT/files"; javac -encoding UTF-8 -source 11 -target 11 -Xlint:-options -cp "$JAR" -d "$OUT/classes" @"$OUT/files"
find "$OUT/classes" -name '*.class' > "$OUT/list"; "$TOOLS/d8" --release --lib "$JAR" --min-api 26 --output "$OUT/dex" @"$OUT/list"
(cd "$OUT/dex" && zip -q ../base.apk classes.dex); "$TOOLS/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"
if [ -z "${KEYSTORE:-}" ]; then KEYSTORE="$OUT/once.jks" KEYSTORE_PASS="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"; keytool -genkeypair -keystore "$KEYSTORE" -storepass "$KEYSTORE_PASS" -alias game -keyalg RSA -keysize 2048 -validity 10000 -dname CN=PartyGameFriends 2> /dev/null; fi
export KEYSTORE_PASS; "$TOOLS/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --v4-signing-enabled false --out "../dist/$APK" "$OUT/aligned.apk"
"$TOOLS/apksigner" verify --min-sdk-version 26 "../dist/$APK"; "$TOOLS/aapt2" dump badging "../dist/$APK" | head -4; ls -l "../dist/$APK"
