---
description: Prove a change works. Replays the repository's verify skills for the files this
  branch touches, writes a verify skill for anything new, and reports the proof. Use when
  verifying, testing or reproducing a change or bug, when asked whether something works, before
  calling work done, and before opening a PR.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/dist/skill-evolution.mjs" --verify)
---

# Verify a change

Verify is the process; proof is its output. A change is verified when you have watched it work in
the thing its users get (the running app, the service, the device), not when it compiles or its
unit tests pass.

Working out how to exercise a feature is the expensive part: which stack to start, what data to
seed, how to sign in, where to look. So it is worked out once and written down as a **verify
skill**, and the next change to that feature replays it.

Verify skills are ordinary skills of this repository. They are the skills of the `verify` domain
in `.claude/skills/skill-rules.json`, one file per feature in `.claude/skills/verify/`, and Thoth
suggests and checks them like any other skill.

## 1. Find the verify skills for this change

Run it from the repository:

```bash
node "${CLAUDE_PLUGIN_ROOT}/dist/skill-evolution.mjs" --verify
```

If it fails with `node: command not found`, tell the user Thoth needs Node.js 18 or later
(https://nodejs.org) and stop.

It compares the branch with its base, uncommitted work included, and prints:

- **VERIFY SKILLS TO REPLAY**: verify skills whose path patterns match a changed file.
- **NO VERIFY SKILL**: changed files none of them covers.
- **VERIFY SKILLS TO FIX**: entries in `skill-rules.json` that can't match or whose file is
  missing. Fix them.

If it says the repository has no `skill-rules.json`, verify skills can't be registered here yet.
Verify the change anyway (steps 2 and 3), report the proof, and mention `/thoth:setup`.

## 2. Read the general verify skill

If `.claude/skills/verify/SKILL.md` exists, read it. It says what holds for every feature in this
repository: the checks CI runs, how to start the stack, seed data and sign in, and what the
report must contain. Do what it asks, with one difference: a script, steps file or fixture it has
you write in a scratch folder belongs with the feature's verify skill (step 4), so the next run
has it.

## 3. Replay

For each skill to replay, read it and run its steps as written. Don't redesign one that works.

- **A step fails.** Find out which side is wrong before changing either. If the change broke the
  behaviour, fix the change and replay. If the skill is out of date (a renamed command, a moved
  route, a changed fixture), fix the skill and say so in the proof. Never loosen what a verify
  skill expects so that a failing change passes.
- **The change adds behaviour the skill doesn't exercise.** Exercise it as well, and add the
  step to the skill if the next change to this feature should rerun it.
- **A bug fix.** Run the steps on the base branch's code first: they should fail there and pass
  on the fix. If they pass on both, they don't test the bug; add the step that does. The general
  verify skill may say how to swap the code in safely; otherwise check the base out in a
  separate worktree.

## 4. Write

For each behaviour under NO VERIFY SKILL that someone can observe, work out how to verify it, get
it passing, then write down how. Step 3's rules for a failing step and for a bug fix apply here
too. A change with no behaviour of its own (docs, comments, a rename the compiler checks) needs
no verify skill; say so in the proof.

- **One verify skill per feature, not per change.** Name the file for the feature
  (`chat-messages.md`), not the ticket. If an existing one is close, add to its patterns and
  steps instead of starting another.
- **Write only what you ran and saw pass** in this session, in the order you ran it.
- **It must replay from a fresh checkout.** Create data with a command or a committed fixture,
  never by hand. Save the scripts, steps files and fixtures the steps use in
  `.claude/skills/verify/<feature>/`, not in a scratch folder.
- **Steps that share state** (an env var, a running server) go in one script, and running it is
  the skill's step.
- **If a test or end-to-end spec already exercises the feature**, the skill is how to run it
  locally and what to look at. Don't rebuild it.
- **No secrets.** Say where a credential comes from (a command, an env var name), never its
  value.
- **Keep the dead ends**, one line each, so the next run doesn't repeat them.

`.claude/skills/verify/chat-messages.md`:

```markdown
# Verify chat messages

## Setup
What must be running and what data must exist, as commands.

## Steps
1. `<command>`: what it does. Expect: <the output or screen that proves it>.

## Gotchas
- <a dead end, and what works instead>
```

Then register it under `domains.verify.skills` in `.claude/skills/skill-rules.json`:

```json
"verify": {
  "path": "verify/SKILL.md",
  "description": "How to prove a change works in this repository",
  "promptTriggers": { "keywords": ["verify", "reproduce", "end to end"] },
  "skills": {
    "chat-messages": {
      "path": "verify/chat-messages.md",
      "description": "A viewer sends a chat message and other viewers see it in the chat panel",
      "promptTriggers": { "keywords": ["chat message", "chat panel"] },
      "fileTriggers": { "pathPatterns": ["src/chat/**", "src/panels/ChatPanel/**"] }
    }
  }
}
```

- `description`: what the skill proves.
- `fileTriggers.pathPatterns`: the feature's own code, not shared code everything imports, or
  every change will replay it. A change to a file they match lists the skill for replay.
- `promptTriggers`: words someone uses when they start work on the feature, so Thoth suggests the
  skill then and the work starts from how to prove it.
- If the `verify` domain isn't there yet, add it. If the repository has no general
  `verify/SKILL.md`, write a short one with what you learned that holds for every feature.

Run step 1 again: the new skill should be listed for replay, with no entry to fix.

## 5. Proof

End with the proof. If the general verify skill defines a report, use it and add the
`Verify skills` line; otherwise:

```
Verified: <the behaviour, in the user's terms>
Verify skills: <skill> -> replayed | written | updated (<why>)
Evidence: <step or command> -> <what it printed or showed>, one line each; screenshots by path
Not verified: <what, and why>
```

The pre-PR gate looks for the `Verify skills:` line at the start of a line of the PR
description. When nothing on the branch changes behaviour someone can observe, write
`Verify skills: none (<why>)`. The gate asks for the line in a repository whose
`skill-rules.json` has a `verify` domain.

A check you could not run is `Not verified`, with the reason. Never report it as passed, and
never swap in a weaker check without saying so.

The proof goes in the PR description: under the template's verification heading if it has one
(such as `## How did you verify it:`), otherwise under `## Proof`. If the work is tracked in an
issue that asks for proof, put it there too. New and changed verify skills, their
scripts and the `skill-rules.json` entry are part of the change: they go in the same PR.
