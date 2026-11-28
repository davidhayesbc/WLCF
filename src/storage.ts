import type { SQLiteDatabase } from 'expo-sqlite';
import { isDraft, type Draft } from './model.ts';

export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version;
  if (version === 0) {
    await db.withExclusiveTransactionAsync(async tx => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS demo_draft (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          payload TEXT NOT NULL
        );
        PRAGMA user_version = 1;
      `);
    });
  } else if (version !== 1) {
    throw new Error('Unsupported draft schema');
  }
}

export async function loadDraft(db: SQLiteDatabase): Promise<Draft | null> {
  const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM demo_draft WHERE id = 1');
  if (!row) return null;
  const value: unknown = JSON.parse(row.payload);
  if (!isDraft(value)) throw new Error('Saved demo draft could not be read');
  return value;
}

export async function saveDraft(db: SQLiteDatabase, draft: Draft): Promise<void> {
  await db.withExclusiveTransactionAsync(async tx => {
    await tx.runAsync(
      'INSERT INTO demo_draft (id, payload) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload',
      JSON.stringify(draft),
    );
  });
}
