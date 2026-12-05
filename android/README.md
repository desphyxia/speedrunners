# Dash Duel for Google TV / Android TV

A small Android TV app (for TCL and other Google TV / Android TV sets): the game
full screen, with a banner in the TV's home row, and both PS4 controllers
connected straight to the TV. No PC or Steam Link needed. The game files are
bundled inside the APK, so it works offline. A new game version means
installing a new APK.

## Install on the TV

1. Pair both controllers: TV Settings → Remotes & Accessories → Pair remote or
   accessory. On a PS4 controller hold **Share + PS** until the light flashes,
   then pick it in the list. Repeat for the second controller.
2. Install **Downloader** (by AFTVnews) from the TV's Play Store.
3. Let it install apps: Settings → Apps → Security & restrictions → Unknown
   sources → turn on **Downloader**. (On some TVs you first enable developer
   options: Settings → System → About → click *Android TV OS build* 7 times.)
4. Open Downloader and enter `desphyxia.github.io/speedrunners/tv` (or the
   direct file `desphyxia.github.io/speedrunners/tv.apk`).
   It downloads the app; choose **Install**, then **Open**. If the download
   doesn't start by itself, press OK on **Download the APK**.
5. Dash Duel now has a banner under Apps on the home screen. Move it to your
   favourites row if you like.

To update, repeat step 4. If the TV says "App not installed", uninstall Dash
Duel first (that build was signed with a different key, see Signing below).

## Controls

Same as on PC: ✕ jump / double jump / wall-jump, R1 (or L1) hold to grapple
(↑ reels in), ↓ or ○ slide,
□ item, OPTIONS start / pause. Each player presses ✕ in the lobby to join.

The TV remote's **Back** goes one step back: race → pause → lobby → closes the
app. The remote's arrows and OK do nothing in the game.

## How it works

`MainActivity` is a full-screen WebView that loads the bundled
`file:///android_asset/game/index.html`. The TV's WebView doesn't pass
controllers to the page, so the app catches the controllers' key and stick
events and forwards them as `window.ddPad.native(pad, kind, index, value)` in
the browser's standard gamepad numbering. `js/input.js` turns those into the
same input sources as real gamepads. Rumble goes the other way through
`window.ddTv.rumble()`. In the TV app the game draws at most 1280 px wide, for
the TV's slower chip. The same approach as Ghost League's TV app.

## Build

```
cd android
gradle assembleRelease     # needs JDK 17+, Gradle 8.14, Android SDK 34
```

The build copies `../index.html` and `../js/` into the APK. The `TV app`
GitHub workflow builds it on pull requests (APK attached to the run) and, on
pushes to `main`, publishes it as the latest release. The `Pages` workflow
then copies it to `desphyxia.github.io/speedrunners/tv.apk`.

## Signing

Android only installs an update over an app signed with the same key. Released
builds use the key in the repository secrets `TV_KEYSTORE_B64` (the PKCS12
keystore, base64) and `TV_KEYSTORE_PASSWORD` (key alias `dashduel`). Without
those secrets each build gets a throwaway key, and you uninstall before
updating. To make a key and add the secrets:

```
pw=$(openssl rand -hex 24)
keytool -genkeypair -keystore tv.keystore -storetype PKCS12 -storepass "$pw" -keypass "$pw" \
  -alias dashduel -keyalg RSA -keysize 2048 -validity 36500 -dname "CN=Dash Duel TV"
gh secret set TV_KEYSTORE_PASSWORD -R desphyxia/speedrunners --body "$pw"
base64 -w0 tv.keystore | gh secret set TV_KEYSTORE_B64 -R desphyxia/speedrunners
```
