import type { Env } from '../env';
import { D1LedgerRepository } from './d1Repo';
import { MemoryLedgerRepository } from './memoryRepo';
import type { LedgerRepository } from './repository';

const memoryRepoSingleton = new MemoryLedgerRepository();

export function getLedgerRepository(env: Env): LedgerRepository {
  if (env.DB) {
    const mode = env.STORAGE_BACKEND === 'sqlite' ? 'sqlite' : 'd1';
    return new D1LedgerRepository(env.DB, mode);
  }
  return memoryRepoSingleton;
}

export type { LedgerRepository } from './repository';
