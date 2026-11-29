import type { SQLiteDatabase } from 'expo-sqlite';
import { sandboxFileId } from './google-sandbox-input.ts';
import { restoreDraft, type Draft } from './model.ts';

export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version;
  if (version === 0 || version === 1 || version === 2) {
    await db.withExclusiveTransactionAsync(async tx => {
      await tx.execAsync(`
        CREATE TABLE IF NOT EXISTS demo_draft (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          payload TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS app_setup (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          volunteer_initials TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS demo_sheet (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          file_id TEXT NOT NULL
        );
        PRAGMA user_version = 3;
      `);
    });
  } else if (version !== 3) {
    throw new Error('Unsupported draft schema');
  }
}

export async function loadDraft(db: SQLiteDatabase): Promise<Draft | null> {
  const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM demo_draft WHERE id = 1');
  if (!row) return null;
  const value: unknown = JSON.parse(row.payload);
  const draft = restoreDraft(value);
  if (!draft) throw new Error('Saved demo draft could not be read');
  return draft;
}

export async function saveDraft(db: SQLiteDatabase, draft: Draft): Promise<void> {
  await db.withExclusiveTransactionAsync(async tx => {
    await tx.runAsync(
      'INSERT INTO demo_draft (id, payload) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload',
      JSON.stringify(draft),
    );
  });
}

export async function loadVolunteerInitials(db: SQLiteDatabase): Promise<string> {
  const row = await db.getFirstAsync<{ volunteer_initials: string }>(
    'SELECT volunteer_initials FROM app_setup WHERE id = 1',
  );
  return row?.volunteer_initials ?? '';
}

export async function saveVolunteerInitials(db: SQLiteDatabase, value: string): Promise<void> {
  if (value.length > 24 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Invalid volunteer initials');
  await db.withExclusiveTransactionAsync(async tx => {
    await tx.runAsync(
      'INSERT INTO app_setup (id, volunteer_initials) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET volunteer_initials = excluded.volunteer_initials',
      value,
    );
  });
}


export async function loadDemoSheet(db: SQLiteDatabase): Promise<string | null> {
  const row = await db.getFirstAsync<{ file_id: string }>('SELECT file_id FROM demo_sheet WHERE id = 1');
  return row && sandboxFileId(row.file_id) === row.file_id ? row.file_id : null;
}

export async function saveDemoSheet(db: SQLiteDatabase, fileId: string | null): Promise<void> {
  if (fileId !== null && sandboxFileId(fileId) !== fileId) throw new Error('Invalid demo Sheet ID');
  await db.withExclusiveTransactionAsync(async tx => {
    if (fileId === null) {
      await tx.execAsync('DELETE FROM demo_sheet WHERE id = 1');
    } else {
      await tx.runAsync(
        'INSERT INTO demo_sheet (id, file_id) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET file_id = excluded.file_id',
        fileId,
      );
    }
  });
}
