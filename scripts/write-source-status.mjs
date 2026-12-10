import { join } from 'node:path';
import { writeSourceStatus } from './source-status.mjs';

const status = writeSourceStatus(join(process.cwd(), 'public', 'source-status.json'));
console.log(JSON.stringify(status, null, 2));
if (status.status === 'different-version') {
  console.error('Source PDF differs from the documented reference. The build will expose this as different-version, not verified.');
}
