# Turning on sign-in

Accounts are off until you connect a Firebase project. Until then the published site shows no sign-in
button at all. While developing (`npm run dev`) the button shows with a note, so you can see the window.

You need a Google account. Firebase's free "Spark" plan is enough and asks for no card. Read the terms
you accept when you create the project; if you are under 18, check them with a parent first.

## 1. Make the project

1. Open [console.firebase.google.com](https://console.firebase.google.com) and choose **Create a project**.
   Turn Google Analytics off; Trajectory does not use it.
2. On the project page choose the web icon (`</>`), give the app a name and register it. Leave Hosting off.
3. Firebase shows a `firebaseConfig` block. Copy `apiKey`, `authDomain`, `projectId` and `appId` into
   [`src/auth/config.ts`](../src/auth/config.ts). These identify the project and are meant to be public.
   (GitHub may point out the `apiKey` when you push; it is not a password.)

## 2. Switch on the ways to sign in

In the left menu open **Security**, **Authentication**, choose **Get started**, then **Sign-in method**:

- **Google**: enable it and pick a support email. People will see that email on Google's sign-in window.
- **Email/Password**: enable the first switch.
- **GitHub**: Firebase shows a callback address ending in `/__/auth/handler`. On GitHub open
  Settings, Developer settings, OAuth Apps, **New OAuth App**. Put your site as the homepage and that
  address as the callback. Copy the Client ID and a new Client secret into Firebase. The secret goes only
  into Firebase, never into this code.

To leave one out, set it to `false` in `SIGN_IN_WITH` in `src/auth/config.ts`.

## 3. Say which web addresses may use it

**Authentication**, **Settings**, **Authorized domains**: add `trajectory-rocketsim.vercel.app` and
`localhost` (new projects do not include `localhost`).

## 4. Make the database

In the left menu open **Databases & Storage**, **Firestore**, then **Create database**. If it asks, take
the **Standard** edition and leave the database ID as it is. Pick a location near you (it cannot be
changed later) and start in **production mode**. Then open the **Rules** tab, replace everything with the contents of [`firestore.rules`](../firestore.rules),
and press **Publish**. These rules are what stop one person reading another's rockets or picture, so do not
skip them or choose "test mode". If you change `firestore.rules` later, publish it again.

## 5. Try it

1. Restart `npm run dev`, press **Sign in** and use Google.
2. Open a rocket, then **File**, **Save as a template**.
3. In Firestore you should see it under `users`, your account's id, `rockets`.
4. Open your account and add a picture. It appears under `users`, your account's id, `profile`.
5. Sign in on a second device and check that the rocket appears under **My rockets** and the picture shows.

Then build and deploy as usual.

## What an account holds

The email address, the name Google or GitHub share, the rockets saved to My rockets (with any imported
motors they use), and a profile picture if one is added. The picture is cropped and shrunk to 192 pixels in
the browser and kept in the same database, so no paid file storage is needed. The design open in the editor is
not uploaded until it is saved. People can delete their account from the account window; that removes their
rockets and picture from the database too. The Privacy page in the app says this, so update it if you change
what is stored.

## Testing without a project

Firebase's local test server stands in for Google. It needs Java 21 or newer.

```powershell
npx firebase-tools@15 emulators:start --project demo-trajectory
```

In a second window:

```powershell
$env:VITE_FIREBASE_EMULATOR = '1'; npm run dev
```
