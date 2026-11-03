// Computes the optimized template for every Nth motor. Run through scripts/build-templates.mjs.
import { writeFileSync } from 'node:fs';
import { MOTORS } from '../src/engine/motors';
import { makeTemplate, type Template } from '../src/engine/templates/optimizer';

const [shardArg, countArg, outArg] = process.argv.slice(2);
const shard = Number(shardArg), count = Number(countArg);
const out: Template[] = [];
MOTORS.forEach((m, i) => {
  if (i % count !== shard) return;
  const { template } = makeTemplate(m, 'altitude', {}, { seed: 1000 + i });
  out.push(template);
  if (out.length % 10 === 0) process.stdout.write(`shard ${shard}: ${out.length}\n`);
});
writeFileSync(outArg!, JSON.stringify(out));
