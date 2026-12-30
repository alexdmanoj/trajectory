import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { gliderExample } from '../src/engine/examples';
import { exportOrk } from '../src/engine/io/orkExport';
import { exportRasAero } from '../src/engine/io/rasaeroExport';
import { exportRockSim } from '../src/engine/io/rocksimExport';
import { everything, starter, twoStage } from './helpers/showcase';
import { haveOpenRocket, loadInOpenRocket } from './helpers/orcheck';

/** OpenRocket reads RockSim and RASAero II files too: the ones made here must open there as the same rocket as the .ork does. Skipped without OpenRocket. */
describe.skipIf(!haveOpenRocket)('RockSim and RASAero II files, opened by OpenRocket 24.12', () => {
  it('are the same rocket', () => {
    const designs = [['mini', starter('mini')], ['classic', starter('classic')], ['mid', starter('mid')], ['l1', starter('l1')], ['two', twoStage()], ['all', everything()]] as const;
    const got = loadInOpenRocket(designs.flatMap(([id, r]) => { const c = exportRasAero(r); return [{ name: `${id}.ork`, data: exportOrk(r) }, { name: `${id}.rkt`, data: exportRockSim(r).text }, { name: `${id}.CDX1`, data: 'text' in c ? c.text : '' }]; }));
    expect(got.filter((g) => g.error)).toEqual([]);
    designs.forEach(([id, r], i) => {
      const a = analyze(r), [ork, rkt, cdx] = [got[3 * i]!, got[3 * i + 1]!, got[3 * i + 2]!];
      console.log(`${id}: weight without motor ${(ork.mass * 1000).toFixed(2)} g as .ork, ${(rkt.mass * 1000).toFixed(2)} g as .rkt; CP ${(ork.cp * 1000).toFixed(1)}, ${(rkt.cp * 1000).toFixed(1)}, ${(cdx.cp * 1000).toFixed(1)} mm`);
      for (const g of [rkt, cdx]) { expect(Math.abs(g.length - ork.length), id).toBeLessThan(2e-4); expect(g.stages, id).toBe(ork.stages); expect(Math.abs(g.cp - ork.cp), id).toBeLessThan(0.003); }
      // OpenRocket makes launch lugs from RockSim files too heavy (also from the RockSim files it writes itself), so those are left out
      const lugs = (g: typeof ork) => g.parts.filter((p) => p.kind === 'LaunchLug').reduce((s, p) => s + p.mass, 0);
      expect(Math.abs((rkt.mass - lugs(rkt)) / (ork.mass - lugs(ork)) - 1), id).toBeLessThan(0.01);
      // a RASAero file holds the loaded weight and balance
      expect(cdx.mass / a.mass, id).toBeCloseTo(1, 2); expect(Math.abs(cdx.cg - a.cg), id).toBeLessThan(5e-4);
      for (const p of ork.parts) {
        if (['AxialStage', 'PodSet', 'RailButton', 'InnerTube', 'LaunchLug'].includes(p.kind)) continue;
        const q = rkt.parts.filter((z) => z.name === p.name && z.kind === p.kind);
        expect(q.length, `${id}: ${p.name}`).toBeGreaterThan(0); expect(Math.abs(q[0]!.mass / p.mass - 1), `${id}: ${p.name}`).toBeLessThan(0.02);
        expect(q.some((z) => Math.abs(z.x - p.x) < 2e-4), `${id}: ${p.name}`).toBe(true);
      }
    });
  }, 120000);
  it('a glider goes along as fins, with the same weight', () => {
    const r = gliderExample(), [ork, rkt] = loadInOpenRocket([{ name: 'glider.ork', data: exportOrk(r) }, { name: 'glider.rkt', data: exportRockSim(r).text }]);
    expect([ork!.error, rkt!.error].filter(Boolean)).toEqual([]);
    console.log(`glider: ${(ork!.mass * 1000).toFixed(2)} g as .ork, ${(rkt!.mass * 1000).toFixed(2)} g as .rkt`);
    expect(Math.abs(rkt!.mass / ork!.mass - 1)).toBeLessThan(0.02); expect(Math.abs(rkt!.length - ork!.length)).toBeLessThan(2e-4);
  }, 60000);
});
