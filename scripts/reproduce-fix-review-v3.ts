import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { observeV3 } from '../tests/fixtures/fix-review-v3';

const phase = process.argv[2] === 'before' ? 'before' : 'after';
const directory = join('audit', 'generated', 'verification');
mkdirSync(directory, { recursive: true });
const file = join(directory, 'fix-review-v3-' + phase + '.json');
writeFileSync(file, JSON.stringify(observeV3(), null, 2) + '\n');
console.log(file);
