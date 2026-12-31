import { authConfigured } from '../../auth/config';
import { useAccount } from '../../store/account';
import { PageShell } from './PageShell';

/** What is kept, where, and how to remove it. Linked from the sign-in window, Settings and the home page. */
export function PrivacyPage() {
  const open = useAccount((s) => s.open);
  return (
    <PageShell title="Privacy" lede="What Trajectory keeps, where it goes, and how to remove it.">
      <section className="val-block">
        <h2>Without an account</h2>
        <p>Your designs, saved rockets and settings stay in this browser on this device. There is no advertising. The website counts visits with Vercel Web Analytics, which uses no cookies: it keeps which page was opened (never the design in its address), the site that sent you there, your country, and your kind of browser and device, and nothing that names you. The desktop app counts nothing. A weather forecast is requested from Open-Meteo when you ask for one, and the landing map loads pictures from OpenStreetMap or Esri. Those services see your internet address, and the place you asked about.</p>
        <p>If you fly at a real place in the 3D flight, the launch site you choose is kept in this browser. Your position is read only when you press Use my location. To show the place, its coordinates go to Open-Meteo for the forecast, the words you search for go to Open-Meteo to find a place, and the map pictures round it come from the US Geological Survey or Esri, the shapes of buildings from OpenFreeMap, and the heights of the land from Terrain Tiles on Amazon. While it is on, this happens each time you open the 3D flight. Turn it off there to stop.</p>
      </section>
      {authConfigured && (
        <>
          <section className="val-block">
            <h2>With an account</h2>
            <p>Accounts are optional. They run on Google Firebase, which stores your email address, a password in scrambled form if you made one, and the name and picture address that Google or GitHub share if you sign in with them. Firebase also records technical details such as your internet address to keep sign-in safe.</p>
            <p>The rockets you save to My rockets are copied to your account, including any motors you imported that they use. The design open in the editor is not, until you save it.</p>
            <p>If you add a profile picture, your browser crops and shrinks it first, and only that small copy is stored. The file you chose is not uploaded. Choose Remove picture in your account to delete it.</p>
            <p>Your account also notes when it was made, which day you last used it, on how many days you have used it, and whether that was the website or the desktop app. It does not record what you do.</p>
            <p>Other users cannot see your rockets or your picture. The people who run this site can. They have an admin page that lists each account’s email address and name, those dates, and its saved rockets: the name, motor, weight and predicted height of each, and whether it looks ready to launch. They use it to see how much Trajectory is used and where people get stuck.</p>
            <p>Nothing is sold or used for advertising. You need to be 13 or older to create an account.</p>
          </section>
          <section className="val-block">
            <h2>Removing it</h2>
            <p>Open <button className="link inline" onClick={() => open()}>your account</button> and choose Delete account. That removes the account, your picture, those dates and the rockets kept with it. Copies in your browser stay until you delete them. You can also ask by email.</p>
          </section>
        </>
      )}
      <section className="val-block">
        <h2>Questions</h2>
        <p>Write to <a href="mailto:alexdmanoj@gmail.com">alexdmanoj@gmail.com</a>.</p>
      </section>
    </PageShell>
  );
}
