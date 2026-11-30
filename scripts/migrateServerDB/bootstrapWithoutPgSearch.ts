import fs from 'node:fs';
import path from 'node:path';

import * as dotenv from 'dotenv';
import dotenvExpand from 'dotenv-expand';
import { migrate as neonMigrate } from 'drizzle-orm/neon-serverless/migrator';
import { migrate as nodeMigrate } from 'drizzle-orm/node-postgres/migrator';

import { runWithLockRetry } from './retry';
import {
  prepareStubbedMigrationsFolder,
  SKIPPED_PG_SEARCH_MIGRATION_TAGS,
} from './stubPgSearchMigrations';

// Load environment variables in the same priority order as scripts/migrateServerDB/index.ts
// so the target database and driver selection match `bun run db:migrate` exactly.
const env = process.env.NODE_ENV || 'development';
dotenvExpand.expand(dotenv.config()); // Load .env
dotenvExpand.expand(dotenv.config({ override: true, path: `.env.${env}` })); // Load .env.[env] and override
dotenvExpand.expand(dotenv.config({ override: true, path: `.env.${env}.local` })); // Load .env.[env].local and override

const migrationsFolder = path.join(__dirname, '../../packages/database/migrations');

/**
 * One-time bootstrap for a database that does not provide the pg_search extension.
 *
 * Applies every migration with the pg_search migrations stubbed out, then verifies with
 * the original files that nothing remains pending. drizzle only compares the newest
 * `created_at`, so once the stubbed runs are recorded, all later `bun run db:migrate`
 * calls — including the Vercel build — skip those migrations even with the original SQL.
 */
const run = async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to run the pg_search-skipping migration bootstrap');
  }

  // getDBInstance refuses to load without KEY_VAULTS_SECRET, but migrations never use the
  // secret. Fill a clearly-marked placeholder unless the environment provides the real one.
  if (!process.env.KEY_VAULTS_SECRET) {
    process.env.KEY_VAULTS_SECRET = 'migration-bootstrap-placeholder';
    console.warn('⚠️  KEY_VAULTS_SECRET is not set; using a placeholder (unused by migrations).');
  }

  const { serverDB } = await import('../../packages/database/src/server');

  const migrateWithFolder = async (folder: string) => {
    await runWithLockRetry(async () => {
      if (process.env.DATABASE_DRIVER === 'node') {
        await nodeMigrate(serverDB, { migrationsFolder: folder });
      } else {
        await neonMigrate(serverDB, { migrationsFolder: folder });
      }
    });
  };

  const stubbedFolder = prepareStubbedMigrationsFolder(migrationsFolder);
  try {
    console.log(
      '⏭️  Applying migrations with pg_search migrations stubbed out: %s',
      SKIPPED_PG_SEARCH_MIGRATION_TAGS.join(', '),
    );
    await migrateWithFolder(stubbedFolder);
    console.log('✅ First pass complete: all migrations recorded, pg_search ones as no-ops.');

    // Reproduces exactly what the Vercel build (`bun run db:migrate`) will do against the
    // original files: it must find nothing pending, because applying them for real would
    // fail on CREATE EXTENSION pg_search.
    console.log('🔎 Verifying with the original migration files...');
    await migrateWithFolder(migrationsFolder);
    console.log('✅ Verified: nothing pending with the original files. 0090/0093 are recorded.');
    console.log(
      '🎉 Done. `bun run db:migrate` (and the Vercel build) can now run against this database.',
    );
  } finally {
    fs.rmSync(stubbedFolder, { force: true, recursive: true });
  }

  process.exit(0);
};

void run().catch((error) => {
  console.error('❌ pg_search-skipping migration bootstrap failed:');
  console.error(error);
  process.exit(1);
});
