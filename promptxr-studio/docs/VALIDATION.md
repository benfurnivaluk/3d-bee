# Validation report

27 December 2026, Linux x86_64. Three kinds of evidence are kept apart: the browser, the native build, and a physical headset.

## Summary

| Level | State |
|---|---|
| Creator app and browser preview | Tested in Chromium |
| Native build | Tested: real, signed APKs, also from a clean container |
| Headset player without a headset | Tested with its own tests and with a simulated OpenXR headset |
| **Physical Quest 3 or 3S** | **Not tested** |
| **Live AI provider** | **Not tested** (tested against a stand-in) |

## What was tested

**Unit tests** (`npm test`, 58 pass): schema, operations, interaction rules, built-in prompts, API, conflicts between two windows, uploads and their limits, AI answers that are invalid, refused or cut off, build states, sign-in, native project files.

**Whole product** (`npm run test:e2e`, 31 checks pass), in Chromium with a real server and worker:

| Demonstration step | Result |
|---|---|
| 1. Museum with three exhibits from a prompt | Pass (built-in generator) |
| 2. Select an exhibit in the 3D view | Pass |
| 3. Change its position and text | Pass |
| 4. Change the lighting with a follow-up, keeping the manual edits | Pass |
| 5. Save, close and reopen | Pass |
| 6. Use all three exhibits in the preview | Pass |
| 7. Build and download the APK | Pass: 82.7 MB, and the packed scene contains the edits |
| 8. Install on a headset | **Open: needs a headset** |
| 9. Explore offline | **Open: needs a headset**. The APK has no internet permission and contains every file |

The same run covers duplicate, delete, undo, redo, adding objects, uploads, interactions, settings, version history, sharing, source download and the project list.

**Headset player** (`npm run test:native`): all five templates pass, 3,143 to 3,165 checks each, in Godot without a headset. This includes the comparison of interaction rules with the browser. Earlier, the player also ran in OpenXR against Monado's simulated headset: two views, two controllers, visitor in the right place.

**Clean container**: both images were built from the Dockerfile and run with the password on. The first development build took 69 seconds. A release build signed with a throwaway key took 36 seconds and was not debuggable. For these tests the base image also trusted the test network's certificate. `compose.yaml` was checked for errors but not started as a whole.

**Source project**: a downloaded archive was unpacked and built with its own `build-apk.sh`, which gave a verified APK.

**Every finished APK is checked** for its signature, identifier, version, 64-bit code, VR settings, listed headsets (quest3, quest3s) and packed scene.

## What is not verified

| Open | What it needs |
|---|---|
| Installing, starting, controls, comfort, text size, offline use | A Quest 3 or 3S with developer mode |
| Frame rate, heat and battery. The budgets are planning values | The same, with Meta's performance tools |
| Quality of AI scenes and follow-ups, time and cost | An Anthropic API key |
| VR in the headset's browser | A headset and an https address |
| Release signing with a real key, and store review | Your key and Meta developer account |
| Firefox and Safari, Windows and macOS, Apple silicon Docker | Those systems |

## First test on a headset

1. Build the sample museum and install it ([INSTALL.md](INSTALL.md)).
2. Turn Wi-Fi off, start the app, and check that the room has the right size and the floor is at your feet.
3. Teleport, turn, select all three exhibits, and read a panel from two metres away.
4. Open the menu: recenter, change the text size, restart, exit.
5. Take the headset off and put it on again: the app should pause and continue.
6. Measure the frame rate. The goal is a steady 72 per second.
7. If all of this passes, set `verified: true` for that headset in `packages/schema/src/validate.ts`.
