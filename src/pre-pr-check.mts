/**
 * Pre-PR gate (PreToolUse hook, Bash matcher)
 *
 * Blocks Claude from opening a pull request until it has reviewed the change. Every repository
 * needs /thoth:self-review; repositories with a skill-rules.json also need /thoth:check-skills,
 * and repositories with a `.claude/skills/verify/` folder also need /thoth:verify.
 *
 * Input (stdin): the PreToolUse hook payload, with the Bash command in `tool_input.command`.
 * Output (stdout): a deny decision when the command opens a PR without the completion marker;
 * nothing otherwise, which lets the command run.
 *
 * The hook is registered with `onFailure: "block"`, so if this script crashes the command is
 * blocked rather than let through.
 */

import { hasSkillRules, hasVerify, useProjectFrom } from './project.mjs';

// gh accepts `-R/--repo` both before and after `pr`: `gh -R o/r pr create`, `gh pr -R o/r create`.
const REPO_OPT = String.raw`(?:\s+(?:-R|--repo)(?:=|\s+)\S+)*`;
const PR_CREATE = new RegExp(String.raw`\bgh${REPO_OPT}\s+pr${REPO_OPT}\s+(create|new)\b`);
const MARKER = 'pre-pr-checks-done';
// Only the documented trailing bash comment counts, not the word inside a title or body.
const MARKER_COMMENT = new RegExp(`(^|\\s)#\\s*${MARKER}\\s*$`);

function denyReason(checkSkills: boolean, verify: boolean): string {
  const names: string[] = [];
  const steps: string[] = [];
  if (checkSkills) {
    names.push('/thoth:check-skills');
    steps.push(
      'Use the Skill tool with skill="thoth:check-skills"\n' +
        '  Review the output and address any skill update suggestions.',
    );
  }
  names.push('/thoth:self-review');
  steps.push(
    'Use the Skill tool with skill="thoth:self-review"\n' +
      '  Fix what the review confirms. Put declined findings in the PR description.',
  );
  // Last, so the proof describes the code the PR contains, review fixes included.
  if (verify) {
    names.push('/thoth:verify');
    steps.push(
      'Use the Skill tool with skill="thoth:verify"\n' +
        '  Replay the recipes for what changed and record new ones. Put the proof in the PR\n' +
        '  description. If the code changed since you last verified, replay again.',
    );
  }
  const checks =
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  const ran =
    names.length === 1 ? 'the review' : names.length === 2 ? 'both checks' : 'all three checks';
  const lines = [`⚠️ BLOCKED: You MUST run ${checks} before creating a PR.`, ''];
  steps.forEach((step, i) => {
    lines.push(`STEP ${i + 1} (MANDATORY):`, `  ${step}`, '');
  });
  const done = steps.length + 1;
  lines.push(
    `STEP ${done} (ONLY after completing the steps above):`,
    '  Commit any changes those steps made, so the PR includes them.',
    `  Re-run your gh pr create command with '# ${MARKER}' appended as a bash comment.`,
    `  Example: gh pr create --title "..." --body "..." # ${MARKER}`,
    '',
    `⛔ DO NOT append '# ${MARKER}' without running ${ran} first.`,
    `   Using the marker without running ${ran} is a violation of project rules.`,
    `   If you already ran ${ran} in this conversation, you may proceed to the last step.`,
  );
  return lines.join('\n');
}

async function main(): Promise<void> {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;

  let command = '';
  let cwd: string | undefined;
  try {
    const payload = JSON.parse(raw);
    command = payload?.tool_input?.command ?? '';
    cwd = payload?.cwd;
  } catch {
    return; // Not a payload we understand: leave the command alone.
  }

  if (!PR_CREATE.test(command) || MARKER_COMMENT.test(command)) return;
  useProjectFrom(cwd);

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: denyReason(hasSkillRules(), hasVerify()),
      },
    }),
  );
}

await main();
