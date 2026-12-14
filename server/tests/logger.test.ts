import { jest } from '@jest/globals';
import { logger } from '../src/utils/logger.js';

// Shaped like a real ingestion key so the assertion is meaningful: the raw
// value must never reach the log stream even when passed as structured data.
const RAW_CREDENTIAL = 'sk_sai_0123456789abcdef_0123456789abcdef0123456789abcdef0123456789abcdef';

describe('logger redaction', () => {
  it('redacts sensitive structured values and never emits the raw credential', () => {
    const writeSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);

    try {
      logger.error('ingestion credential rejected', {
        credential: RAW_CREDENTIAL,
        apiKey: RAW_CREDENTIAL,
        nested: { secret: RAW_CREDENTIAL, label: 'safe' },
      });

      const output = writeSpy.mock.calls.map((call) => String(call[0])).join('');

      expect(output).not.toContain(RAW_CREDENTIAL);
      expect(output.match(/\[REDACTED\]/g)).toHaveLength(3);
      expect(output).toContain('safe');
    } finally {
      writeSpy.mockRestore();
    }
  });
});
