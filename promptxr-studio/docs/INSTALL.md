# Install your app on Meta Quest

The same guide is in the app under **Install on Meta Quest**. You need a Quest 3 or 3S, a phone with the Meta Horizon app, a computer, and a USB-C cable that carries data. Steps 1 to 3 are only needed once.

## 1. Get a developer account

1. Sign in at [developers.meta.com](https://developers.meta.com/horizon/) with the Meta account used on the headset.
2. Create or join a developer organization. You must be 18 or older.
3. Verify your account with a phone number or a payment method when asked.

## 2. Turn on developer mode

In the Meta Horizon app on your phone: headset icon → **Headset Settings** → **Developer Mode** → on. If the setting is missing, check step 1 and restart the headset.

## 3. Connect the headset

1. Install Android's [platform tools](https://developer.android.com/tools/releases/platform-tools), which contain `adb`. On Windows, also install Meta's ADB driver from [Meta's set-up page](https://developers.meta.com/vr/documentation/native/android/mobile-device-setup/).
2. Connect the cable and put the headset on.
3. Choose **Always allow from this computer**, then **Allow**.
4. Run `adb devices`. The headset is listed with the word `device`.

Meta's free [developer hub](https://developers.meta.com/vr/documentation/unity/ts-mqdh-getting-started/) for Windows and macOS shows connected headsets in a window instead.

## 4. Install

```bash
adb install -r My-Museum-1.0.1-dev.apk
```

Wait for `Success`.

## 5. Start

In the headset, open **Library**, open the filter, choose **Unknown Sources**, and select your app ([Meta's quick start](https://developers.meta.com/horizon/essentials/quick-start/)). It works with Wi-Fi off.

## Controls

| | |
|---|---|
| Trigger | Select what the beam points at |
| Grip | Hold to pick up, release to put down |
| Stick forward | Aim, release to teleport |
| Stick left or right | Turn in steps |
| Menu, B or Y | Pause, recenter, restart, exit, text size, volume, subtitles |

## Update

Build again and repeat step 4. The project keeps its app identifier and signing key, and the version number goes up, so the new app replaces the old one.

## Problems

| What you see | What to do |
|---|---|
| `adb devices` shows nothing | Try another cable, check developer mode, install the ADB driver on Windows |
| `unauthorized` | Put the headset on and accept the question. Reconnect the cable if you do not see it |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | The installed app has another signing key. Remove it: `adb uninstall <app identifier>` |
| `INSTALL_FAILED_VERSION_DOWNGRADE` | A newer version is installed. Remove it first |
| `INSTALL_FAILED_OLDER_SDK` | Update the headset software |
| The app is not in the library | Look under Unknown Sources, then restart the headset |

Written from Meta's pages in December 2026. The steps have not been tried on a headset by the makers of this studio.
