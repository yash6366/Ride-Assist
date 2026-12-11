import { AsyncLocalStorage } from 'async_hooks';

export interface DbRlsContext {
  userId?: string;
  role: 'driver' | 'admin' | 'super_admin' | 'system_auth' | 'anonymous';
}

const storage = new AsyncLocalStorage<DbRlsContext>();

export function runWithDbContext<T>(ctx: DbRlsContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function getDbContext(): DbRlsContext | undefined {
  return storage.getStore();
}
