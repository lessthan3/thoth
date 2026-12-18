/**
 * Pre-PR gate (PreToolUse hook, Bash matcher)
 *
 * Blocks Claude from opening a pull request until it has reviewed the change. Every repository
 * needs /thoth:self-review; repositories with a skill-rules.json also need /thoth:check-skills,
 * and repositories whose skill-rules.json has a `verify` domain also need /thoth:verify.
 *
 * The marker is an honour system, and Claude learns to append it up front. So in a repository
 * that verifies, the gate also reads the PR description and blocks until it holds the proof
 * /thoth:verify writes: a `Verify skills:` line.
 *
 * Input (stdin): the PreToolUse hook payload, with the Bash command in `tool_input.command`.
 * Output (stdout): a deny decision when the command opens a PR without the completion marker or
 * without the proof; nothing otherwise, which lets the command run.
 *
 * The hook is registered with `onFailure: "block"`, so if this script crashes the command is
 * blocked rather than let through.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { PROJECT_DIR, hasSkillRules, hasVerify, useProjectFrom } from './project.mjs';
// gh accepts `-R/--repo` both before and after `pr`: `gh -R o/r pr create`, `gh pr -R o/r create`.
const REPO_OPT = String.raw `(?:\s+(?:-R|--repo)(?:=|\s+)\S+)*`;
const PR_CREATE = new RegExp(String.raw `\bgh${REPO_OPT}\s+pr${REPO_OPT}\s+(create|new)\b`);
const MARKER = 'pre-pr-checks-done';
// Only the documented trailing bash comment counts, not the word inside a title or body.
const MARKER_COMMENT = new RegExp(`(^|\\s)#\\s*${MARKER}\\s*$`);
const BODY_FILE = /(?:--body-file|-F)(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))/;
// The line of the proof that names the verify skills, at the start of a line of the description. A
// body passed inline may carry its newlines as a literal `\n`, or open with the line.
const PROOF_LINE = /(?:^|\n|\\n|["'])[ \t>*_-]*Verify skills:[ \t*_]*\S/;
/**
 * True when the PR description holds the proof. The description is the command's own text
 * (`--body`, or a heredoc that writes the file) plus the `--body-file`, when it can be read.
 */
function hasProof(command, cwd) {
    let text = command;
    const match = BODY_FILE.exec(command);
    const file = match?.[1] ?? match?.[2] ?? match?.[3];
    if (file) {
        try {
            const path = resolve(cwd, file.replace(/^~(?=\/)/, homedir()));
            text += `\n${readFileSync(path, 'utf-8')}`;
        }
        catch {
            // Not there yet, or not a path: the command's own text is all there is to read.
        }
    }
    return PROOF_LINE.test(text);
}
const NO_PROOF = [
    "⚠️ BLOCKED: the PR description has no proof from /thoth:verify.",
    '',
    'This repository has verify skills (the `verify` domain in skill-rules.json). The description',
    'must hold the proof block /thoth:verify ends with, including its `Verify skills:` line.',
    '',
    'STEP 1 (MANDATORY):',
    '  Use the Skill tool with skill="thoth:verify"',
    "  Follow it even if you verified the change another way: it writes down how, as a verify",
    '  skill the next change to this feature replays. If you already ran it in this',
    '  conversation, skip to step 2.',
    '',
    'STEP 2:',
    '  Put its proof block in the PR description, under the verification heading if the template',
    '  has one. Pass the description with --body or --body-file, then re-run the command.',
    '',
    '⛔ DO NOT write a `Verify skills:` line for a skill you did not replay or write.',
].join('\n');
function denyReason(checkSkills, verify) {
    const names = [];
    const steps = [];
    if (checkSkills) {
        names.push('/thoth:check-skills');
        steps.push('Use the Skill tool with skill="thoth:check-skills"\n' +
            '  Review the output and address any skill update suggestions.');
    }
    names.push('/thoth:self-review');
    steps.push('Use the Skill tool with skill="thoth:self-review"\n' +
        '  Fix what the review confirms. Put declined findings in the PR description.');
    // Last, so the proof describes the code the PR contains, review fixes included.
    if (verify) {
        names.push('/thoth:verify');
        steps.push('Use the Skill tool with skill="thoth:verify"\n' +
            '  Replay the verify skills for what changed and write new ones. Put the proof in the\n' +
            '  PR description: the gate looks for its `Verify skills:` line. If the code changed\n' +
            '  since you last verified, replay again.');
    }
    const checks = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    const ran = names.length === 1 ? 'the review' : names.length === 2 ? 'both checks' : 'all three checks';
    const lines = [`⚠️ BLOCKED: You MUST run ${checks} before creating a PR.`, ''];
    steps.forEach((step, i) => {
        lines.push(`STEP ${i + 1} (MANDATORY):`, `  ${step}`, '');
    });
    const done = steps.length + 1;
    lines.push(`STEP ${done} (ONLY after completing the steps above):`, '  Commit any changes those steps made, so the PR includes them.', `  Re-run your gh pr create command with '# ${MARKER}' appended as a bash comment.`, `  Example: gh pr create --title "..." --body "..." # ${MARKER}`, '', `⛔ DO NOT append '# ${MARKER}' without running ${ran} first.`, `   Using the marker without running ${ran} is a violation of project rules.`, `   If you already ran ${ran} in this conversation, you may proceed to the last step.`);
    return lines.join('\n');
}
async function main() {
    let raw = '';
    for await (const chunk of process.stdin)
        raw += chunk;
    let command = '';
    let cwd;
    try {
        const payload = JSON.parse(raw);
        command = payload?.tool_input?.command ?? '';
        cwd = payload?.cwd;
    }
    catch {
        return; // Not a payload we understand: leave the command alone.
    }
    if (!PR_CREATE.test(command))
        return;
    useProjectFrom(cwd);
    let reason;
    if (!MARKER_COMMENT.test(command))
        reason = denyReason(hasSkillRules(), hasVerify());
    else if (hasVerify() && !hasProof(command, cwd ?? PROJECT_DIR))
        reason = NO_PROOF;
    else
        return;
    process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: reason,
        },
    }));
}
await main();
