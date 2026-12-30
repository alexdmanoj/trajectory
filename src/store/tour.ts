import { create } from 'zustand';
import { findById } from '../engine/model';
import { useDesign } from './design';
import { useSettings } from './settings';
import { useUI, type Route } from './ui';

export interface TourStep {
  id: string;
  title: string;
  body: string;
  /** A little joke shown under the text, to keep the tour light. */
  joke?: string;
  target?: string; // CSS selector; omit for a centred card
  /** The page this step is on (the editor unless it says otherwise): the tour goes there by itself. */
  route?: Route;
  /** Get the screen ready for this step, so a step that was skipped cannot leave it with nothing to show. */
  enter?: () => void;
  place?: 'auto' | 'below' | 'corner';
  /** Interactive steps wait for the user to do something. */
  action?: string;
  done?: (snap: Snapshot) => boolean;
}

interface Snapshot { baseSpan: number | null; baseMotor: string | undefined }

const selectedType = () => {
  const { rocket, selectedId } = useDesign.getState();
  return selectedId ? findById(rocket, selectedId)?.c.type : undefined;
};
const finSpan = () => {
  const f = useDesign.getState().rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'fins');
  return f && f.type === 'fins' ? f.span : null;
};
const motorId = () => {
  const m = useDesign.getState().rocket.stages.flatMap((s) => s.components.flatMap((p) => p.children)).find((c) => c.type === 'motor');
  return m && m.type === 'motor' ? m.motorId : undefined;
};

/** Select the fin set so the next step has something to edit, even if the person skipped the step before. */
function selectFins() {
  const { rocket, select } = useDesign.getState();
  const f = rocket.stages.flatMap((st) => st.components.flatMap((p) => p.children)).find((c) => c.type === 'fins');
  if (f) select(f.id);
}

export const STEPS: TourStep[] = [
  { id: "welcome", title: "Welcome to Trajectory", body: "In about three minutes you will change a rocket, watch its stability react, pick a real motor and see where everything is. Nothing here can break, and Ctrl+Z undoes anything.", joke: "Fair warning: the puns in this tour are 100% unstable. Good news: unlike your rocket, you can undo them." },
  { id: "tree", title: "Your rocket is a list of parts", body: "Nose cone, body tube, fins, parachute and motor all live here. Click a part to edit it, drag body parts to reorder them, and use “+ Add part” for more.", target: "[data-tour=tree]", joke: "Nose cone, body tube, fins: the only family where the one at the back does all the pushing." },
  { id: "view", title: "This is your rocket", body: "The black-and-white dot is the Center of Gravity (CG): where it balances. The orange dot is the Center of Pressure (CP): where the air pushes. For a stable flight the orange dot must sit behind the black one. Scroll over the picture to zoom.", target: "[data-tour=stage]", place: "corner", joke: "The CP and the CG are like a good team: the CP has to stay behind and let the CG lead, or everything ends in a tumble." },
  { id: "pick-fins", title: "Try it: select the fins", body: "Click “Fin set” in the parts list.", target: "[data-tour=tree]", action: "Click “Fin set”", joke: "Fins have a lot of sweep. It is their whole personality.", done: () => selectedType() === 'fins' },
  { id: "edit-span", title: "Make the fins bigger", body: "Change “Span” (how far the fins stick out). Type a number like 55, or math like 40*1.5, or units like 2 in. You can also drag the little grips on the fin in the picture.", target: "[data-tour=props]", action: "Change the Span value", joke: "Bigger fins mean more stability and more drag. Like most things in life, it is a trade-off.", enter: selectFins, done: (s) => s.baseSpan !== null && finSpan() !== null && Math.abs(finSpan()! - s.baseSpan) > 1e-5 },
  { id: "stats", title: "Everything updates instantly", body: "Stability margin measures how far behind the balance point the air pushes, in body widths (calibers). Green (1 to 2.5) is good, yellow is a warning, red is unsafe. Bigger fins moved the orange dot back.", target: "[data-tour=stats]", place: "below", joke: "Green is good, yellow is “hmm”, and red is “please step away from the launch pad”." },
  { id: "doctor", title: "The Design Doctor", body: "Under the parts list it shows every check it makes and what it measured: stability, speed off the rail, fin flutter, landing speed and more. A problem says what each fix will change before you press it.", target: "[data-tour=doctor]", joke: "It never sends a bill, and it only says “take two fins and call me in the morning” when it means it." },
  { id: "3d", title: "See it in 3D", body: "Switch to the 3D view and drag to look around. You can click and resize parts there too.", target: "[data-tour=viewtoggle]", action: "Click “3D”", joke: "Careful, there are three dimensions in there. We counted.", done: () => useSettings.getState().view === '3d' },
  { id: "open-lib", title: "Real parts and motors", body: "Open the library to browse Estes, Quest, AeroTech, Cesaroni and Loki motors, plus standard tubes, nose cones, fins and parachutes. You can even add your own motor from an .eng file.", target: "[data-tour=libbtn]", action: "Click “Parts & motors”", joke: "718 motors. Picking one is the hardest part of the hobby, right after finding the launch lug you dropped in the grass.", done: () => useUI.getState().libraryOpen },
  { id: "pick-motor", title: "Pick a motor", body: "The Apogee column predicts how high your rocket flies on each motor. Press “Use” on one that interests you.", target: "[data-tour=library]", place: "corner", action: "Press “Use” on a motor", joke: "Choose wisely: too little power is an expensive paperweight, too much is a very short hobby.", enter: () => useUI.getState().openLibrary('motors'), done: (s) => motorId() !== undefined && motorId() !== s.baseMotor },
  { id: "fly", title: "Watch it fly", body: "Once a motor is chosen, “Fly in 3D” plays the simulated flight with a countdown, wind and live numbers. Drag to look around the rocket. You can change the wind there and fly it again.", target: "[data-tour=fly]", place: "below", joke: "No rockets were harmed in the making of this simulation. Several were gloriously unstable, though." },
  { id: "tools", title: "Menus for the details", body: "Analyze has the landing-zone map, a real weather forecast, “what if” tuning and safety checks. Build has the print kit, the build sheet and a step-by-step guide to making and 3D modelling the rocket. File has templates, save, open, share, and import or export of OpenRocket files.", target: "[data-tour=tools]", place: "below", joke: "Yes, there is a button for everything except making the rocket quieter." },
  { id: "detail", title: "Too much on screen? Switch to Beginner", body: "Trajectory starts in Advanced view, which shows every setting. This switch in Settings hides the expert fields (wall thickness, materials, mass overrides, balance and pressure points). You can flip it back any time, and the search (Ctrl+K) finds it too: type “beginner”.", target: "[data-tour=detail-level]", route: "settings", joke: "Advanced is for people who say “I’ll read the manual later”. Beginner is for people who actually do." },
  { id: "finish", title: "You are ready to design", body: "Back in the editor, “Est. apogee” shows the predicted peak height with your motor. Remember: these are estimates. Always follow NAR / TRA safety codes before you fly.", target: "[data-tour=stats]", place: "below", joke: "That is it! You now know more about rockets than most people. Go forth and launch. (Safely. Please.)" },
];

interface TourState {
  active: boolean; step: number; snap: Snapshot;
  start: () => void; next: () => void; back: () => void; stop: (completed?: boolean) => void;
}

export const TOUR_KEY = 'liftoff.tour.done';

function enter(step: number): Snapshot {
  const id = STEPS[step]?.id;
  if (id !== 'pick-motor') useUI.getState().closeLibrary(); // the library only belongs to its own step
  STEPS[step]?.enter?.();
  return {
    baseSpan: id === 'edit-span' ? finSpan() : null,
    baseMotor: id === 'pick-motor' ? motorId() : undefined,
  };
}

export const useTour = create<TourState>()((set, get) => ({
  active: false, step: 0, snap: { baseSpan: null, baseMotor: undefined },
  start: () => { useUI.getState().closeLibrary(); useSettings.getState().setView('2d'); set({ active: true, step: 0, snap: enter(0) }); },
  next: () => {
    const n = get().step + 1;
    if (n >= STEPS.length) { get().stop(true); return; }
    set({ step: n, snap: enter(n) });
    queueMicrotask(check);
  },
  back: () => { const n = Math.max(0, get().step - 1); set({ step: n, snap: enter(n) }); },
  stop: (completed) => {
    if (completed) { try { localStorage.setItem(TOUR_KEY, '1'); } catch { /* ignore */ } }
    set({ active: false });
  },
}));

// Auto-advance interactive steps when the user does the thing.
function check() {
  const t = useTour.getState();
  if (!t.active) return;
  const step = STEPS[t.step];
  if (step?.done?.(t.snap)) setTimeout(() => { if (useTour.getState().step === t.step) useTour.getState().next(); }, 700);
}
useDesign.subscribe(check);
useSettings.subscribe(check);
useUI.subscribe(check);
