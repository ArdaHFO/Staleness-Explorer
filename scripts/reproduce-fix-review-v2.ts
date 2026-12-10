import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { observeV2Cases } from '../tests/fixtures/fix-review-v2';

const phase = process.argv[2] === 'before' ? 'before' : 'after';
const directory = join('audit', 'generated', 'verification');
mkdirSync(directory, { recursive: true });
const file = join(directory, 'fix-review-v2-' + phase + '.json');
writeFileSync(file, JSON.stringify(observeV2Cases(), null, 2) + '\n');
console.log(file);
