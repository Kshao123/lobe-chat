import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Migrations that depend on the ParadeDB `pg_search` extension. On a database that
 * cannot install it (e.g. plain PostgreSQL or a managed provider without the
 * extension), `bun run db:migrate` fails on these. Stubbing them records them as
 * applied so every later `db:migrate` skips them, even with the original SQL.
 */
export const SKIPPED_PG_SEARCH_MIGRATION_TAGS = [
  '0090_enable_pg_search',
  '0093_add_bm25_indexes_with_icu',
] as const;

const STUBBED_SQL = 'SELECT 1;';

interface MigrationJournalEntry {
  tag: string;
}

interface MigrationJournal {
  entries: MigrationJournalEntry[];
}

/**
 * Builds a temporary copy of the migrations folder for one bootstrap run, with the
 * `pg_search` migrations replaced by no-ops.
 *
 * drizzle's migrator only reads `meta/_journal.json` and each `<tag>.sql`, so
 * snapshots are deliberately not copied. Does not modify the tracked migrations.
 */
export const prepareStubbedMigrationsFolder = (sourceMigrationsFolder: string): string => {
  const journalPath = path.join(sourceMigrationsFolder, 'meta', '_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as MigrationJournal;
  const journalTags = new Set(journal.entries.map((entry) => entry.tag));

  const missingTags = SKIPPED_PG_SEARCH_MIGRATION_TAGS.filter((tag) => !journalTags.has(tag));
  if (missingTags.length > 0) {
    throw new Error(
      `Expected pg_search migrations are missing from the journal: ${missingTags.join(', ')}. ` +
        'If they were renamed or removed, update SKIPPED_PG_SEARCH_MIGRATION_TAGS.',
    );
  }

  const skippedTags = new Set<string>(SKIPPED_PG_SEARCH_MIGRATION_TAGS);
  const stubbedFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'lobe-migrations-no-pg-search-'));
  fs.mkdirSync(path.join(stubbedFolder, 'meta'), { recursive: true });
  fs.copyFileSync(journalPath, path.join(stubbedFolder, 'meta', '_journal.json'));

  for (const { tag } of journal.entries) {
    const targetPath = path.join(stubbedFolder, `${tag}.sql`);
    if (skippedTags.has(tag)) {
      fs.writeFileSync(targetPath, STUBBED_SQL);
    } else {
      fs.copyFileSync(path.join(sourceMigrationsFolder, `${tag}.sql`), targetPath);
    }
  }

  return stubbedFolder;
};
