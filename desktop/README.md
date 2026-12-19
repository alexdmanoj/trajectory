# Trajectory for Windows

The website, packaged as a Windows program with its own window and installer. Everything runs on the computer; maps and weather still need internet. Sign-in is off in the app, because Google and GitHub only allow it from the website, so saved rockets stay on that computer.

## Make the installer

From the `liftoff` folder:

```
npm install --prefix desktop
npm run desktop
```

The installer is `desktop/release/Trajectory-Setup.exe`. Publish it as a GitHub release with that exact file name: the site's "Download for Windows" buttons link to `releases/latest/download/Trajectory-Setup.exe`, so the newest release is always the one people get. To try the app without installing it, run `npm run build:desktop`, then `npm start --prefix desktop`.

The installer isn't signed with a code-signing certificate, so Windows shows "Windows protected your PC" the first time. Click **More info**, then **Run anyway**.
