import { execFileSync } from 'node:child_process';

/**
 * Point git at the committed `.githooks` directory. Invoked from the `prepare`
 * lifecycle script.
 *
 * Kept as a Node script rather than a shell one-liner: `> /dev/null 2>&1` and
 * `|| true` do not exist under cmd.exe on Windows, where the redirection
 * failure kills the `&&` chain and fails `pnpm i` with
 * `ERR_PNPM_EXECUTOR_LIFECYCLE_SCRIPT_FAILED`.
 */
try {
  execFileSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' });
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
} catch {
  // Not a git checkout (e.g. tarball install) or git unavailable — skip silently.
}
