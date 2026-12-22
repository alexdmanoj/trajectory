# Trajectory for Windows and Mac

The website, packaged as a desktop program with its own window. Everything runs on the computer; maps and weather still need internet.

The app serves its files from a small web server inside itself, at `http://localhost:47821`, which only that computer can reach. Firebase accepts `localhost`, so signing in works as it does on the website. Email and password sign in inside the app. Google refuses to sign anyone in inside an app's own window, so from 0.1.4 Google and GitHub open in the person's own web browser: the app opens its sign-in page there with a one-time code, the page posts Google's or GitHub's answer back to `/__signin` on the app's address, and the app signs in with it. Only the app's own page holding the current code is listened to. Versions 0.1.0 and 0.1.1 used an `app://` address instead; the first time a newer version opens, it copies what they saved.

## Make the Windows installer

From the `liftoff` folder:

```
npm install --prefix desktop
npm run desktop
```

This makes `desktop/release/Trajectory-Setup.exe`, `Trajectory-Setup.exe.blockmap` and `latest.yml`. Publish all three in a GitHub release (tag `vX.Y.Z`, matching `version` in `desktop/package.json`):

- The site's "Download for Windows" buttons link to `releases/latest/download/Trajectory-Setup.exe`, so the newest release is always the one people get.
- The app looks for a newer version a few seconds after it opens, and from Settings, Your data, **Check for updates**. It reads `latest.yml` from the newest release, downloads the new installer in the background, and installs it when the person clicks **Restart and install**.

The installer isn't signed with a code-signing certificate, so Windows shows "Windows protected your PC" the first time. Click **More info**, then **Run anyway**.

## The Mac app

A Mac app can only be built on a Mac, so GitHub builds it: `.github/workflows/mac-app.yml` runs when a release is published, builds `Trajectory-mac.dmg` (one app for Intel and Apple silicon) and attaches it to that release. To build it for an existing release, run the "Mac app" workflow by hand under Actions with the release tag.

The Mac app is signed ad hoc, not by Apple, so:

- The first time it opens, macOS says it can't check the app. Open **System Settings**, **Privacy & Security**, and click **Open Anyway**.
- It can't replace itself. When a newer version is out it says so, and the button opens the download of the new `.dmg`.
