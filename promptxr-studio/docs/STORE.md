# Publishing in Meta's store

This is separate from installing a test build, and the studio does not submit apps.

What the studio gives you: a release APK, not debuggable, signed with your own key, for 64-bit Quest 3 and 3S, with target SDK 34, head tracking marked as required and no internet permission.

What you still have to do:

1. Set your own `PXR_APP_ID_PREFIX` and create the project after that. The store does not let you change an identifier later.
2. Create the release key, back it up, and make a **Release** build (Build for Quest → Advanced).
3. Replace every placeholder, and check the licences in the source project's `ASSETS.md`.
4. Test on each headset you list: comfort, frame rate, text size, pause and resume, offline use.
5. Create the app in Meta's developer dashboard, with its privacy policy, content rating, pictures and description.
6. Read the current rules, because Meta changes them: [manifest requirements](https://developers.meta.com/horizon/resources/publish-mobile-manifest/) and the submission pages linked there.

The studio has not been through a store review. Expect some work, for example on the app icon, which is the studio's default.
