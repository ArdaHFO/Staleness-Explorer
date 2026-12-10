import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..');
const reference = JSON.parse(readFileSync(join(projectRoot, 'source-reference.json'), 'utf8'));

export function readSourceStatus(pdfPath = process.env.SOURCE_PDF || reference.path) {
  const checkedAt = new Date().toISOString();
  const base = {
    checkedAt,
    path: pdfPath,
    expectedSha256: reference.expectedSha256,
    title: reference.title,
    equations: reference.equations,
    referenceNote: reference.referenceNote,
    page2FlowchartUsed: reference.page2FlowchartUsed,
  };
  if (!pdfPath || !existsSync(pdfPath)) {
    return {
      ...base,
      status: 'unavailable',
      actualSha256: null,
      match: false,
      message: 'Source PDF is not available at the configured path. Mathematical regressions remain runnable.',
    };
  }
  try {
    const bytes = readFileSync(pdfPath);
    const actualSha256 = createHash('sha256').update(bytes).digest('hex');
    const match = actualSha256.toLowerCase() === reference.expectedSha256.toLowerCase();
    return {
      ...base,
      status: match ? 'verified' : 'different-version',
      actualSha256,
      match,
      bytes: bytes.length,
      message: match
        ? 'Source PDF matches the documented reference SHA-256.'
        : 'Source PDF differs from the documented reference SHA-256. It is not silently approved; review equations and version before replacing the reference.',
    };
  } catch (error) {
    return {
      ...base,
      status: 'unavailable',
      actualSha256: null,
      match: false,
      message: `Source PDF could not be read: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function writeSourceStatus(outputPath) {
  const status = readSourceStatus();
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(status, null, 2));
  return status;
}

export { reference as sourceReference };
