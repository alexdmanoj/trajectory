import { create } from 'zustand';
import { useDesign } from '../../store/design';
import { usePlayer } from '../../store/player';
import { useTour } from '../../store/tour';
import { useUI } from '../../store/ui';
import { missionReadyDesign, setPayload } from './designs';
import { getMission } from './missions';
import { useNasa } from './store';

export interface TutorialStep {
  id: string;
  title: string;
  body: string;
  /** A second paragraph, for the part people usually trip over. */
  tip?: string;
  /** CSS selector of the thing to point at; none means a card in the middle. */
  target?: string;
  /** A button that does the step for you. */
  tryIt?: { label: string; run: () => void };
}

/** Get the screen ready: the editor, NASA Mission Mode, the checklist open on the right. */
export function prepare() {
  if (usePlayer.getState().open) usePlayer.getState().closePlayer();
  const ui = useUI.getState();
  if (ui.route !== 'editor') ui.go('editor');
  const n = useNasa.getState();
  if (n.mode !== 'mission') n.setMode('mission');
  if (n.dock !== 'right') n.setDock('right');
}

export const STEPS: TutorialStep[] = [
  {
    id: 'goal',
    title: 'The game in one minute',
    body: 'You are an engineer at mission control. Each mission gives you a job: lift a payload (the science instruments) to a height, on a budget, and bring it back safely.',
    tip: 'You win by building a rocket that passes five checks. The more checks you pass, and the less money you spend, the higher your score (out of 1000).',
  },
  {
    id: 'mission',
    title: '1. Pick a mission',
    body: 'Four missions, from easy to hard. Mission 1 is on Earth. Missions 3 and 4 are on Mars and the Moon, where gravity and air are different.',
    tip: 'New here? Start with Mission 1.',
    target: '[data-nasa="mission"]',
    tryIt: { label: 'Choose Mission 1', run: () => useNasa.getState().setMission(1) },
  },
  {
    id: 'checks',
    title: '2. The five checks',
    body: 'Each row is one rule. A green ✓ means your rocket passes it. A red ✕ means it does not yet. The bar shows how close you are.',
    tip: 'Highest point = how high it flies. Payload weight = how much science you carry. Budget = what it costs. Stability = will it fly straight (measured in “cal”, body widths). Safe landing = how gently it comes down.',
    target: '[data-nasa="checks"]',
  },
  {
    id: 'ready',
    title: '3. Easiest start: a ready-made rocket',
    body: 'This loads a rocket that already passes the mission. Press it, then see all five checks turn green.',
    tip: 'Then change things on purpose and watch the checks. You can press Undo to get your own design back.',
    target: '[data-nasa="actions"]',
    tryIt: { label: 'Load the ready-made rocket', run: () => { const r = missionReadyDesign(getMission(useNasa.getState().missionId)); if (r) useDesign.getState().openDesign(r); } },
  },
  {
    id: 'payload',
    title: '4. Payload: the reason for the trip',
    body: 'Payload is the weight of science you carry. The mission needs a minimum. Type the grams here, or press Fill to match the mission.',
    tip: 'Payload costs money ($0.50 a gram), so you pay for what you carry.',
    target: '[data-nasa="payload"]',
    tryIt: { label: 'Fill to the mission’s payload', run: () => useDesign.getState().update((r) => { setPayload(r, getMission(useNasa.getState().missionId).payloadG); }, 'nasa-payload') },
  },
  {
    id: 'cost',
    title: '5. Budget: what everything costs',
    body: 'Open “Cost” to see the price of each part. The motor is usually the biggest bill: a bigger motor goes higher but costs more.',
    tip: 'Cheaper materials and a smaller parachute save money too. This is a game price list, not real prices.',
    target: '[data-nasa="cost"]',
  },
  {
    id: 'edit',
    title: '6. Change the rocket',
    body: 'Click any part in the list on the left, then change its numbers on the right. Try another motor with the “Parts & motors” button. The checklist updates as you go.',
    tip: 'If a check fails, the checklist tells you what to try.',
    target: '[data-tour="tree"]',
  },
  {
    id: 'fly',
    title: '7. Fly it',
    body: 'Press Fly mission to watch your rocket launch in 3D, on Earth, Mars or the Moon. Use the speed menu and the slider at the bottom to skip ahead.',
    tip: 'The checklist stays on screen while you fly.',
    target: '[data-nasa="actions"]',
  },
  {
    id: 'debrief',
    title: '8. The debrief and your score',
    body: 'When the rocket lands, a report shows each check, flight numbers, your score and an engineer rank. Highest point is worth up to 300 points, the other four checks up to 150 each, and up to 100 bonus points for money left over.',
    tip: 'Press Optimize Design to improve it, or Next Mission when you are happy.',
  },
  {
    id: 'worlds',
    title: 'Mars and the Moon',
    body: 'Mars has very thin air, so a parachute barely slows you. The Moon has no air at all: no drag, and no parachute. That mission is a pure ballistic hop, so the landing is not judged.',
    tip: 'Want the plain designer back? Use the switch at the top: Standard Designer.',
    target: '.nasa-badge',
  },
];

interface TutorialState { active: boolean; step: number; start: () => void; stop: () => void; next: () => void; back: () => void }

export const useTutorial = create<TutorialState>()((set, get) => ({
  active: false,
  step: 0,
  start: () => { if (useTour.getState().active) useTour.getState().stop(); prepare(); set({ active: true, step: 0 }); },
  stop: () => { useNasa.getState().markTourSeen(); set({ active: false }); },
  next: () => { const s = get(); if (s.step >= STEPS.length - 1) { s.stop(); return; } set({ step: s.step + 1 }); },
  back: () => set((s) => ({ step: Math.max(s.step - 1, 0) })),
}));
