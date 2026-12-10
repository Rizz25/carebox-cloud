# CareBox Cloud

CareBox is a phone-friendly dashboard for the three-compartment ESP8266 reminder box. GitHub Pages serves the dashboard and Firebase Realtime Database stores live device status and activity. A small Node.js bridge on your laptop relays commands to the ESP8266 over Wi-Fi. The laptop must stay on and be able to reach both the box and the internet. The existing Arduino sketch remains on the ESP8266 and continues handling locally saved reminders.

## 1. Set up Firebase

1. Open the [Firebase console](https://console.firebase.google.com/) and create a project. You can leave Google Analytics disabled.
2. Create a **Realtime Database** in **locked mode**. In its **Rules** editor, paste the contents of `database.rules.json` and publish.
3. Under **Authentication → Sign-in method**, enable **Email/Password**. Configure the laptop bridge with the account that will control the box.
4. In **Project settings**, add a **Web app**. Copy its configuration object into `docs/firebase-config.js` in place of the placeholders. Include `databaseURL` from the Realtime Database page if the copied object omits it. For the API key and database URL, use values from that same Firebase project.
5. In **Authentication → Settings → Authorized domains**, add your GitHub Pages hostname, such as `YOUR-USERNAME.github.io`, if Firebase asks for it.

Never put your Firebase password or hotspot credentials in the repository. The Firebase Web config is intended for client-side use. The database rules keep each account's CareBox data and profile private.

## 2. Start the bridge on your laptop

1. Install **Node.js 22 or newer**. Open a terminal in this folder.
2. Copy `.env.example` to a new file named `.env`. On Windows, run `copy .env.example .env` in Command Prompt or `Copy-Item .env.example .env` in PowerShell.
3. In `.env`, enter the Firebase demo email and password and the current `http://...` address from the ESP8266 Serial Monitor. Use quotes around values if they contain spaces or a number sign.
4. Connect your laptop and the ESP8266 to the same network. Check that the laptop can open the original CareBox page.
5. Run `npm install`, then `npm start`. Leave this terminal open. Run only one copy of the bridge per box and account. If the box changes IP, update `.env` and restart the bridge.

## 3. Publish the phone dashboard

1. Create a GitHub repository and upload the project files. Keep the `docs` folder structure. Leave `.env`, `node_modules` and your Arduino sketch with real credentials out of the repository.
2. In **Settings → Pages**, choose **Deploy from a branch**, your main branch and **/docs**, then save.
3. Open the published HTTPS address on your phone, sign in, and optionally add the page to your home screen. The phone can use the internet through Wi-Fi or mobile data while the bridge stays online.

## Edit your profile

Open **Profile** in the bottom navigation to view your sign-in email and save a display name or photo. CareBox resizes the photo before saving it to your account. If an earlier sharing rules file was published, paste the current `database.rules.json` into **Firebase Console → Realtime Database → Rules** and publish it to remove those permissions.

## Personal reminder times on one CareBox

1. Keep the laptop bridge signed in with the original account that controls the physical box. Publish the included `database.rules.json` under **Firebase Console → Realtime Database → Rules**.
2. Have each person create their own account. In **Firebase Console → Authentication → Users**, find the original account's User UID and each new account's User UID.
3. In **Realtime Database → Data**, add `boxAssignments` if needed. For each approved user, add a child whose key is that user's UID and whose **string value** is the original account's UID. Leave other entries intact when adding a user. Once assigned, the user can sign in normally and gets the box automatically.
4. Install this version of `bridge.js`, `carebox-api.js`, and `timer-ownership.js` together in the configured laptop bridge folder, then restart its single bridge process. Keep the existing `.env` and `docs/firebase-config.js`. Publish this version of the dashboard after the bridge is updated. The multi-time ESP8266 sketch already on the box supports this change.

On its first run, the bridge assigns the schedules already on the box to the original account. In the dashboard, each account can edit or remove only its own times. The physical box uses up to five distinct times per compartment across all assigned accounts. If two accounts select the same time, it uses one slot and rings once. Deleting one account's copy leaves the other copy active.

The medicine name and repeat days are shared by the compartment. The original account can set them before other accounts add times. Other accounts can set times after that, and the medicine name and days stay fixed while those accounts have reminders. The original account also manages compartment enable settings and the clock. Use the cloud dashboard to edit managed schedules. While the bridge is running, it reapplies the approved combined schedule if it differs from a change made through the ESP8266's local page.

## Test for the rubric

1. The phone should show **Connected**, the box clock and all three compartments.
2. Save a test reminder two minutes ahead. Confirm **Reminder saved** and check the database under `carebox/<user UID>/state/boxes` and `events`.
3. Wait until the buzzer sounds and the red LED turns on. The activity log should show **Alarm started**.
4. Open the correct lid and hold it open for a couple of seconds. The phone should show **Lid open**, and the log should show **Lid opened**. Reload the page to show the log persists.
5. If the laptop bridge stops, the cloud page marks the device offline after about 12 seconds. Use the ESP8266's original local page to manage the device until the bridge reconnects.

The bridge samples hardware every 1.5 seconds, so very quick lid movements or events while the bridge is offline may not appear in the cloud log. The dashboard shows the latest 30 events. This prototype supports one box per Firebase account. Use demo names for the presentation.

- [Firebase Realtime Database setup](https://firebase.google.com/docs/database/web/start)
- [GitHub Pages publishing settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
