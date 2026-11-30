import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  prepareStubbedMigrationsFolder,
  SKIPPED_PG_SEARCH_MIGRATION_TAGS,
} from './stubPgSearchMigrations';

const tempFolders: string[] = [];
const trackFolder = (folder: string) => {
  tempFolders.push(folder);
  return folder;
};

afterEach(() => {
  for (const folder of tempFolders.splice(0)) {
    fs.rmSync(folder, { force: true, recursive: true });
  }
});

const createSourceFolder = (entries: { tag: string; sql: string }[]) => {
  const folder = trackFolder(fs.mkdtempSync(path.join(os.tmpdir(), 'lobe-migrations-fixture-')));
  fs.mkdirSync(path.join(folder, 'meta'), { recursive: true });
  fs.writeFileSync(
    path.join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      entries: entries.map(({ tag }, idx) => ({
        breakpoints: true,
        idx,
        tag,
        version: '7',
        when: idx,
      })),
    }),
  );
  for (const { tag, sql } of entries) {
    fs.writeFileSync(path.join(folder, `${tag}.sql`), sql);
  }
  return folder;
};

describe('prepareStubbedMigrationsFolder', () => {
  it('stubs only the pg_search migrations and preserves every other file', () => {
    const source = createSourceFolder([
      { sql: 'CREATE TABLE a ();', tag: '0001_init' },
      { sql: 'CREATE EXTENSION IF NOT EXISTS pg_search;', tag: '0090_enable_pg_search' },
      {
        sql: 'ALTER TABLE topics ADD COLUMN description text;',
        tag: '0091_topics_add_description',
      },
      { sql: 'CREATE INDEX x ON t USING bm25 (id);', tag: '0093_add_bm25_indexes_with_icu' },
      { sql: 'CREATE TABLE b ();', tag: '0175_latest' },
    ]);

    const stubbed = trackFolder(prepareStubbedMigrationsFolder(source));

    expect(fs.readFileSync(path.join(stubbed, '0090_enable_pg_search.sql'), 'utf8')).toBe(
      'SELECT 1;',
    );
    expect(fs.readFileSync(path.join(stubbed, '0093_add_bm25_indexes_with_icu.sql'), 'utf8')).toBe(
      'SELECT 1;',
    );
    expect(fs.readFileSync(path.join(stubbed, '0091_topics_add_description.sql'), 'utf8')).toBe(
      'ALTER TABLE topics ADD COLUMN description text;',
    );
    expect(fs.readFileSync(path.join(stubbed, 'meta', '_journal.json'), 'utf8')).toBe(
      fs.readFileSync(path.join(source, 'meta', '_journal.json'), 'utf8'),
    );
    expect(fs.readdirSync(stubbed).sort()).toEqual(
      [
        '0001_init.sql',
        '0090_enable_pg_search.sql',
        '0091_topics_add_description.sql',
        '0093_add_bm25_indexes_with_icu.sql',
        '0175_latest.sql',
        'meta',
      ].sort(),
    );
  });

  it('fails loudly when a pg_search migration is missing from the journal', () => {
    const source = createSourceFolder([{ sql: 'SELECT 1;', tag: '0001_init' }]);

    expect(() => prepareStubbedMigrationsFolder(source)).toThrowError(
      /Expected pg_search migrations are missing from the journal: 0090_enable_pg_search/,
    );
  });

  it('stubs the real migrations folder without dropping any migration', () => {
    const realFolder = path.join(__dirname, '../../packages/database/migrations');
    const journal = JSON.parse(
      fs.readFileSync(path.join(realFolder, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: { tag: string }[] };

    const stubbed = trackFolder(prepareStubbedMigrationsFolder(realFolder));

    const journalTags = journal.entries.map(({ tag }) => tag);
    for (const tag of SKIPPED_PG_SEARCH_MIGRATION_TAGS) {
      expect(journalTags).toContain(tag);
      expect(fs.readFileSync(path.join(stubbed, `${tag}.sql`), 'utf8')).toBe('SELECT 1;');
    }
    expect(fs.readdirSync(stubbed).filter((name) => name.endsWith('.sql'))).toHaveLength(
      journalTags.length,
    );
  });
});
