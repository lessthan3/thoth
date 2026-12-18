/**
 * What a branch changed, read from git. Shared by skill evolution and its verify skills.
 */

import { readFileSync, statSync } from 'fs';
import { join } from 'path';
import { execFileSync } from 'child_process';
import { PROJECT_DIR } from './project.mjs';

export interface FileChange {
  path: string;
  additions: number;
  deletions: number;
  isNew: boolean;
}

export type ChangeSource = 'committed' | 'working-tree';

function parseNumstat(output: string): FileChange[] {
  return output
    .trim()
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const parts = line.split('\t');
      const [additions, deletions, path] = parts;
      return {
        path: path || '',
        additions: parseInt(additions) || 0,
        deletions: parseInt(deletions) || 0,
        isNew: deletions === '0' || parseInt(deletions) === 0,
      };
    })
    // Exclude .claude changes from analysis
    .filter((f) => f.path && !f.path.startsWith('.claude/'));
}

/**
 * Runs git with an argument list, never a shell: refs come from skill-rules.json and env vars,
 * which a cloned repository controls. Returns null when git fails (usually an unknown ref).
 */
export function git(args: string[]): string | null {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      encoding: 'utf-8',
      cwd: PROJECT_DIR,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

/** The remote's default branch, for a repository that doesn't configure a base branch. */
export function defaultBranch(): string | null {
  const head = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])?.trim();
  return head ? head.replace(/^origin\//, '') : null;
}

/** The base branch a diff is taken against: the environment's, else the configured one. */
export function baseName(baseBranch: string): string {
  return process.env.GITHUB_BASE_REF || process.env.BASE_BRANCH || baseBranch;
}

const branchPoints = new Map<string, string | null>();

/**
 * The commit this branch forked from: the merge-base of HEAD and the first base ref that
 * resolves (`origin/<base>`, then `<base>`). The base comes from GITHUB_BASE_REF, BASE_BRANCH or
 * config.baseBranch; anything that isn't a valid branch name (including `-option` lookalikes) is
 * ignored. Null when no base resolves, e.g. a shallow CI clone or no remote.
 */
export function branchPoint(baseBranch: string): string | null {
  const target = baseName(baseBranch);
  if (branchPoints.has(target)) return branchPoints.get(target)!;

  let point: string | null = null;
  if (git(['check-ref-format', '--branch', target]) !== null) {
    for (const ref of [`refs/remotes/origin/${target}`, `refs/heads/${target}`]) {
      point = git(['merge-base', ref, 'HEAD'])?.trim() || null;
      if (point) break;
    }
  }
  branchPoints.set(target, point);
  return point;
}

export function splitLines(output: string | null): string[] {
  return (output ?? '').trim().split('\n').filter(Boolean);
}

/**
 * Untracked files never appear in `git diff`, so an all-new branch would read as
 * empty. Enumerated separately rather than via `git add -N`, which would mutate
 * the user's index.
 */
function getUntrackedFiles(projectDir: string): FileChange[] {
  return splitLines(git(['ls-files', '--others', '--exclude-standard']))
    .filter((p) => !p.startsWith('.claude/'))
    .map((p) => {
      let additions = 0;
      try {
        const full = join(projectDir, p);
        if (statSync(full).size <= 1_000_000) {
          const text = readFileSync(full, 'utf-8');
          // Count lines like git: a trailing newline doesn't start a new line.
          additions = text.split('\n').length - (text === '' || text.endsWith('\n') ? 1 : 0);
        }
      } catch {
        // Unreadable: still worth reporting as a new file.
      }
      return { path: p, additions, deletions: 0, isNew: true };
    });
}

export function getChangedFiles(
  baseBranch = 'main',
): { files: FileChange[]; source: ChangeSource } {
  const projectDir = PROJECT_DIR;
  const point = branchPoint(baseBranch);

  if (point) {
    // A base-relative diff is authoritative: if the base resolves, its answer
    // stands even when empty (branch is level with its base). Decide on the raw
    // diff, before parseNumstat drops `.claude/` paths: a branch that only
    // commits skill edits still has committed work.
    const committed = git(['diff', '--numstat', '--no-renames', point, 'HEAD']);
    if (committed?.trim()) {
      // Analyze the branch as it stands, uncommitted edits included, so a skill
      // or doc Claude just updated counts as updated before it's committed.
      const files = parseNumstat(git(['diff', '--numstat', '--no-renames', point]) ?? committed);
      return { files: files.concat(getUntrackedFiles(projectDir)), source: 'committed' };
    }
  } else {
    // No base to compare against: guess from the last commit, plus uncommitted work.
    const last =
      git(['diff', '--numstat', '--no-renames', 'HEAD~1', 'HEAD']) ??
      git(['show', '--numstat', '--no-renames', '--format=', 'HEAD']);
    if (last?.trim()) {
      const files = parseNumstat(git(['diff', '--numstat', '--no-renames', 'HEAD~1']) ?? last);
      return { files: files.concat(getUntrackedFiles(projectDir)), source: 'committed' };
    }
  }

  // Nothing committed to analyze — fall back to the working tree so an
  // in-progress change doesn't report a clean bill of health. Without a HEAD
  // (fresh repo) the diff fails and only untracked files apply.
  const working = parseNumstat(git(['diff', '--numstat', '--no-renames', 'HEAD']) ?? '').concat(
    getUntrackedFiles(projectDir)
  );
  return working.length > 0
    ? { files: working, source: 'working-tree' }
    : { files: [], source: 'committed' };
}
