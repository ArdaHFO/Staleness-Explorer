import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
// @ts-expect-error shared Node ESM helper
import { readSourceStatus, sourceReference } from '../scripts/source-status.mjs';

describe('dynamic source PDF status', () => {
  it('reports unavailable for a missing file instead of claiming verification', () => {
    const status = readSourceStatus('C:\\this\\path\\does\\not\\exist\\main.pdf');
    expect(status.status).toBe('unavailable');
    expect(status.actualSha256).toBeNull();
    expect(status.expectedSha256).toBe(sourceReference.expectedSha256);
  });

  it('reports a different version and keeps the documented expected hash', () => {
    const dir = mkdtempSync(join(tmpdir(), 'staleness-source-'));
    const file = join(dir, 'not-the-paper.pdf');
    writeFileSync(file, 'different source bytes');
    const status = readSourceStatus(file);
    expect(status.status).toBe('different-version');
    expect(status.match).toBe(false);
    expect(status.expectedSha256).toBe('FE7D63893FFD3EA718D73D01682ABDADD205C8A7A776E880D8C7D7368926B1D3');
    expect(status.actualSha256).not.toBe(status.expectedSha256);
  });

  it('verifies the selected local PDF when it is present', () => {
    const status = readSourceStatus();
    expect(['verified', 'unavailable']).toContain(status.status);
    if (status.status === 'verified') {
      expect(status.actualSha256?.toLowerCase()).toBe(status.expectedSha256?.toLowerCase());
    }
  });
});
