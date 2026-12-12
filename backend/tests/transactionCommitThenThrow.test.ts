import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  commitThenThrow,
  getPool,
  resetTestDatabase,
  withTransaction,
} from '../src/config/database';
import { AppError } from '../src/utils/errors';

/**
 * Final-audit regression: failed-PIN counters and refresh-token-replay revocation were written inside
 * withTransaction and then a throw ROLLED THEM BACK on real PostgreSQL. pg-mem ignores ROLLBACK, so the
 * behaviour cannot be asserted through data here; assert the transaction contract (COMMIT vs ROLLBACK).
 */
describe('withTransaction commit-then-throw contract', () => {
  const statements: string[] = [];

  beforeAll(async () => {
    await resetTestDatabase();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    statements.length = 0;
  });

  async function recordStatements(): Promise<void> {
    const pool = await getPool();
    const originalConnect = pool.connect.bind(pool) as () => Promise<any>;
    vi.spyOn(pool, 'connect').mockImplementation((async () => {
      const client = await originalConnect();
      const originalQuery = client.query.bind(client);
      client.query = ((text: unknown, ...rest: unknown[]) => {
        if (typeof text === 'string') statements.push(text.trim().toUpperCase());
        return originalQuery(text, ...rest);
      }) as typeof client.query;
      const originalRelease = client.release.bind(client);
      client.release = ((...args: unknown[]) => {
        client.query = originalQuery;
        client.release = originalRelease;
        return originalRelease(...args);
      }) as typeof client.release;
      return client;
    }) as never);
  }

  it('rolls back on an ordinary error', async () => {
    await recordStatements();
    await expect(
      withTransaction(async () => {
        throw new AppError('boom', 401, 'INVALID_CREDENTIALS');
      })
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(statements).toContain('ROLLBACK');
    expect(statements).not.toContain('COMMIT');
  });

  it('commits, then rethrows the inner AppError unchanged', async () => {
    await recordStatements();
    const inner = new AppError('Invalid mobile number or 4-digit PIN.', 401, 'INVALID_CREDENTIALS');
    const err = await withTransaction(async () => {
      throw commitThenThrow(inner);
    }).catch((e: unknown) => e);
    expect(err).toBe(inner);
    expect(statements).toContain('COMMIT');
    expect(statements).not.toContain('ROLLBACK');
  });
});
