import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

type BindParam = null | number | bigint | string | Uint8Array;

function normalizeParams(values: unknown[]): BindParam[] {
  return values.map((v) => {
    if (v === undefined || v === null) return null;
    if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'bigint' ||
      v instanceof Uint8Array
    ) {
      return v;
    }
    if (typeof v === 'boolean') return v ? 1 : 0;
    return String(v);
  });
}

class SqlitePreparedStatement implements D1PreparedStatement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: BindParam[];

  constructor(db: DatabaseSync, sql: string, params: BindParam[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new SqlitePreparedStatement(
      this.db,
      this.sql,
      normalizeParams(values),
    );
  }

  private createMeta(changes = 0, lastRowId = 0) {
    return {
      duration: 0,
      size_after: 0,
      rows_read: 0,
      rows_written: changes,
      last_row_id: lastRowId,
      changed_db: changes > 0,
      changes,
    };
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    if (colName !== undefined) {
      return (row[colName] ?? null) as T | null;
    }
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as T[];
    return {
      results: rows,
      success: true,
      meta: this.createMeta(0, 0),
    };
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    const changes = Number(info.changes ?? 0);
    const lastRowId = Number(info.lastInsertRowid ?? 0);
    return {
      results: [] as T[],
      success: true,
      meta: this.createMeta(changes, lastRowId),
    };
  }

  raw<T = unknown[]>(options: { columnNames: true }): Promise<[string[], ...T[]]>;
  raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>;
  async raw<T = unknown[]>(
    options?: { columnNames?: boolean },
  ): Promise<T[] | [string[], ...T[]]> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as Array<Record<string, unknown>>;
    if (rows.length === 0) {
      return options?.columnNames ? ([[], ...[]] as unknown as [string[], ...T[]]) : [];
    }
    const keys = Object.keys(rows[0]);
    const dataRows = rows.map((row) => keys.map((k) => row[k]) as unknown as T);
    if (options?.columnNames) {
      return [keys, ...dataRows];
    }
    return dataRows;
  }

  executeSync(): D1Result<Record<string, unknown>> {
    const trimmed = this.sql.trimStart().toUpperCase();
    const isReader =
      trimmed.startsWith('SELECT') ||
      trimmed.startsWith('PRAGMA') ||
      trimmed.startsWith('WITH');

    const stmt = this.db.prepare(this.sql);
    if (isReader) {
      const rows = stmt.all(...this.params) as Array<Record<string, unknown>>;
      return {
        results: rows,
        success: true,
        meta: this.createMeta(0, 0),
      };
    }

    const info = stmt.run(...this.params);
    const changes = Number(info.changes ?? 0);
    const lastRowId = Number(info.lastInsertRowid ?? 0);
    return {
      results: [],
      success: true,
      meta: this.createMeta(changes, lastRowId),
    };
  }
}

export class SqliteD1Database implements D1Database {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
  }

  prepare(query: string): D1PreparedStatement {
    return new SqlitePreparedStatement(this.db, query);
  }

  async batch<T = unknown>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    const results: D1Result<T>[] = [];
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      for (const stmt of statements) {
        if (stmt instanceof SqlitePreparedStatement) {
          results.push(stmt.executeSync() as D1Result<T>);
        } else {
          results.push(await stmt.run<T>());
        }
      }
      this.db.exec('COMMIT;');
      return results;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // Ignore rollback errors
      }
      throw err;
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    this.db.exec(query);
    return { count: 1, duration: 0 };
  }

  withSession(): D1DatabaseSession {
    throw new Error('D1 Sessions are not used by BoloKhata.');
  }

  async dump(): Promise<ArrayBuffer> {
    return new ArrayBuffer(0);
  }

  applyMigrations(migrationsDir: string): void {
    let files: string[] = [];
    try {
      files = readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();
    } catch {
      return;
    }

    for (const file of files) {
      const sql = readFileSync(join(migrationsDir, file), 'utf8');
      if (sql.trim()) {
        this.db.exec(sql);
      }
    }
  }

  close(): void {
    this.db.close();
  }
}
