import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function writeEscalate(runDir, payload) {
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, 'escalate.json'), `${JSON.stringify(payload, null, 2)}\n`);
}

export function clearEscalate(runDir) {
  rmSync(join(runDir, 'escalate.json'), { force: true });
}
