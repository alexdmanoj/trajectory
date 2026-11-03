import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { decodeShare, encodeShare, parseDesign, serializeDesign, validateRocket } from '../src/engine/designfile';
import { makeComponent, type Child } from '../src/engine/model';
import { buildStarter, STARTERS } from '../src/engine/starters';

describe('design files and share links', () => {
  const rocket = () => {
    const r = buildStarter(STARTERS[4]!);
    r.name = "Maya's Star Blaster";
    r.stages[0]!.components[1]!.children.push(makeComponent('railbutton') as Child, makeComponent('tubefins') as Child);
    r.stages[0]!.components[0]!.color = '#e8470b';
    return r;
  };
  it('a saved file opens as the same rocket, with the same stability, and new ids', () => {
    const r = rocket(); const back = parseDesign(serializeDesign(r));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.rocket.name).toBe(r.name);
    expect(analyze(back.rocket).margin).toBeCloseTo(analyze(r).margin, 9);
    expect(back.rocket.stages[0]!.components[0]!.color).toBe('#e8470b');
    expect(back.rocket.id).not.toBe(r.id);
    const ids = new Set(back.rocket.stages.flatMap((s) => s.components.flatMap((p) => [p.id, ...p.children.map((c) => c.id)])));
    expect(ids.size).toBe(r.stages.flatMap((s) => s.components.flatMap((p) => [p, ...p.children])).length);
  });
  it('a share link round-trips and is short enough to paste', () => {
    const r = rocket(); const code = encodeShare(r);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(code.length).toBeLessThan(2500);
    const back = decodeShare(code);
    expect(back.ok && analyze(back.rocket).mass).toBeCloseTo(analyze(r).mass, 9);
  });
  it('refuses damaged, foreign and hostile input with a plain reason, and keeps sizes in range', () => {
    for (const bad of ['', 'not json', '{}', '{"format":"liftoff-design","version":9}', '{"format":"liftoff-design","version":1,"rocket":{"stages":[]}}', '{"format":"liftoff-design","version":1,"rocket":{"stages":[{"components":[{"type":"evil"}]}]}}']) {
      const res = parseDesign(bad); expect(res.ok).toBe(false); if (!res.ok) expect(res.reason.length).toBeGreaterThan(10);
    }
    expect(decodeShare('@@@').ok).toBe(false);
    expect(decodeShare('A'.repeat(300000)).ok).toBe(false);
    const huge = rocket(); (huge.stages[0]!.components[0] as { length: number }).length = 1e9;
    const res = validateRocket(JSON.parse(JSON.stringify(huge)));
    expect(res.ok && (res.rocket.stages[0]!.components[0] as { length: number }).length).toBe(2);
    expect(validateRocket({ stages: [{ components: [{ type: 'nose', length: Number.POSITIVE_INFINITY, children: [] }] }] } as never).ok).toBe(false);
  });
});
