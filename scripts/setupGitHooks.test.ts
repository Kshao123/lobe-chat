import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const scriptPath = path.join(__dirname, 'setupGitHooks.mjs');

const testRoots: string[] = [];

afterEach(() => {
  for (const root of testRoots.splice(0)) rmSync(root, { force: true, recursive: true });
});

const makeTempDir = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'setup-git-hooks-'));
  testRoots.push(root);
  return root;
};

// Regression: `prepare` used to be a shell one-liner (`git rev-parse --git-dir >
// /dev/null 2>&1 && ... || true`) that fails under cmd.exe on Windows, aborting
// `pnpm i`. The hook setup must now work from any shell, including outside a git
// checkout (tarball installs), where it is a silent no-op.
describe('setupGitHooks (prepare)', () => {
  it('succeeds quietly outside a git repository', () => {
    expect(
      execFileSync(process.execPath, [scriptPath], { cwd: makeTempDir(), encoding: 'utf8' }),
    ).toBe('');
  });

  it('points core.hooksPath at .githooks inside a git repository', () => {
    const root = makeTempDir();
    execFileSync('git', ['init', '--quiet'], { cwd: root });

    execFileSync(process.execPath, [scriptPath], { cwd: root });

    const hooksPath = execFileSync('git', ['config', 'core.hooksPath'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(hooksPath.trim()).toBe('.githooks');
  });
});
