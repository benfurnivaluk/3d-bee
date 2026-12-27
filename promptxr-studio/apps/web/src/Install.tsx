import { useEffect } from 'react';
import { Shell } from './Home.tsx';

const DOC = { setup: 'https://developers.meta.com/vr/documentation/native/android/mobile-device-setup/', hub: 'https://developers.meta.com/vr/documentation/unity/ts-mqdh-getting-started/', start: 'https://developers.meta.com/horizon/essentials/quick-start/', adb: 'https://developer.android.com/tools/releases/platform-tools' };
const Out = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

export function InstallPage() {
  useEffect(() => { document.title = 'Install on Meta Quest - PromptXR Studio'; }, []);
  return (
    <Shell>
      <article className="guide">
        <h1>Install your app on Meta Quest</h1>
        <p>You need a Meta Quest 3 or 3S, a phone with the Meta Horizon app, a computer, and a USB-C cable that carries data. The first three steps are only needed once.</p>
        <h2>1. Get a developer account</h2>
        <ol><li>Sign in at <Out href="https://developers.meta.com/horizon/">developers.meta.com</Out> with the Meta account that is used on the headset.</li><li>Create a developer organization, or join one. You must be 18 or older.</li><li>Verify your account with a phone number or a payment method when Meta asks for it.</li></ol>
        <h2>2. Turn on developer mode</h2>
        <ol><li>Turn the headset on and keep it near your phone.</li><li>In the Meta Horizon app, tap the headset icon, then <b>Headset Settings</b>, then <b>Developer Mode</b>.</li><li>Turn it on. If the setting is missing, check step 1 and restart the headset.</li></ol>
        <h2>3. Connect the headset to your computer</h2>
        <ol><li>Install Android's free <Out href={DOC.adb}>platform tools</Out>, which contain the <code>adb</code> program. On Windows, also install Meta's ADB driver, linked from <Out href={DOC.setup}>Meta's set-up page</Out>.</li><li>Connect the cable and put the headset on.</li><li>In the headset, choose <b>Always allow from this computer</b>, then <b>Allow</b>.</li><li>In a terminal on the computer, run <code>adb devices</code>. The headset should be listed with the word <code>device</code>.</li></ol>
        <p className="note">Prefer a window to a terminal? Meta's free <Out href={DOC.hub}>developer hub</Out> for Windows and macOS shows connected headsets and manages the apps on them.</p>
        <h2>4. Install the app</h2>
        <ol><li>In the studio, choose <b>Build for Quest</b>, then <b>Download Meta Quest app</b>. You get a file that ends in <code>.apk</code>.</li><li>In a terminal, type <code>adb install -r </code>, drag the file into the window, and press Enter.</li><li>Wait for the word <code>Success</code>.</li></ol>
        <h2>5. Start it</h2>
        <ol><li>In the headset, open the <b>Library</b>.</li><li>Open the filter and choose <b>Unknown Sources</b>.</li><li>Select your app. It works without the internet, so you can turn Wi-Fi off.</li></ol>
        <h2>Controls in the headset</h2>
        <dl className="facts"><dt>Trigger</dt><dd>Select what the beam points at</dd><dt>Grip</dt><dd>Hold to pick something up, release to put it down</dd><dt>Stick forward</dt><dd>Aim, then release to teleport</dd><dt>Stick left or right</dt><dd>Turn in steps</dd><dt>Menu, B or Y</dt><dd>Pause, recenter, restart, exit, text size, volume, subtitles</dd></dl>
        <h2>Update the app</h2>
        <p>Build again, download the new file and repeat step 4. The new version replaces the old one. Sideloaded apps are not included in Meta's cloud backup.</p>
        <h2>If something goes wrong</h2>
        <dl className="problems">
          <dt><code>adb devices</code> shows nothing</dt><dd>Try another cable, because many only charge. Check that developer mode is on. On Windows, install the ADB driver.</dd>
          <dt>It shows <code>unauthorized</code></dt><dd>Put the headset on and accept the question. If you do not see one, unplug the cable and connect it again.</dd>
          <dt><code>INSTALL_FAILED_UPDATE_INCOMPATIBLE</code></dt><dd>The installed app was signed with another key, for example by a different build machine. Remove it from the headset first, then install again.</dd>
          <dt><code>INSTALL_FAILED_VERSION_DOWNGRADE</code></dt><dd>A newer version is installed. Remove it first if you really want the older one.</dd>
          <dt><code>INSTALL_FAILED_OLDER_SDK</code></dt><dd>Update the headset software in its settings, then try again.</dd>
          <dt>The app is not in the library</dt><dd>Look under Unknown Sources. Restart the headset if it is still missing.</dd>
        </dl>
        <h2>Publishing in Meta's store</h2>
        <p>That is a separate process. It needs a release build signed with your own key, a store listing, and Meta's review. This studio does not submit apps for you. See <code>docs/STORE.md</code>.</p>
        <p className="note">Meta changes its menus now and then. If a name differs, check <Out href={DOC.setup}>Meta's device set-up page</Out> and its <Out href={DOC.start}>quick start</Out>. These steps were written from those pages in December 2026. They have not been tried on a headset by the makers of this studio.</p>
      </article>
    </Shell>
  );
}
