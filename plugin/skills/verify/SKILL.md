---
description: Prove a change works. Replays the recorded verify recipes for the files this branch
  touches, records a recipe for anything new, and reports the proof. Use when verifying, testing
  or reproducing a change or bug, when asked whether something works, before calling work done,
  and before opening a PR.
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/dist/verify-recipes.mjs")
---

# Verify a change

Verify is the process; proof is its output. A change is verified when you have watched it work in
the thing its users get (the running app, the service, the device), not when it compiles or its
unit tests pass.

Working out how to exercise a feature is the expensive part: which stack to start, what data to
seed, how to sign in, where to look. So it is worked out once and recorded as a **recipe**, and
the next change to that feature replays it. Recipes are files in
`.claude/skills/verify/recipes/`, committed with the code.

## 1. Find the recipes for this change

Run it from the repository:

```bash
node "${CLAUDE_PLUGIN_ROOT}/dist/verify-recipes.mjs"
```

If it fails with `node: command not found`, tell the user Thoth needs Node.js 18 or later
(https://nodejs.org) and stop.

It compares the branch with its base, uncommitted work included, and prints:

- **REPLAY**: recipes whose `covers` patterns match a changed file.
- **NO RECIPE**: changed files no recipe covers.
- **RECIPES TO FIX**: recipes whose frontmatter is broken or incomplete. Fix them.

If it warns that the base branch isn't in this checkout, it saw only the last commit and the
uncommitted work. Fetch the base and run it again.

## 2. Read this repository's verify skill

If `.claude/skills/verify/SKILL.md` exists, read it. It is the repository's toolkit: the checks
CI runs, how to start the stack, seed data and sign in, and what its report must contain. Do what
it asks, with one difference: a script, steps file or fixture it has you write in a scratch
folder belongs in the recipe (step 4), so the next run has it.

## 3. Replay

For each REPLAY recipe, read it and run its steps as written. Don't redesign a recipe that works.

- **A step fails.** Find out which side is wrong before changing either. If the change broke the
  behaviour, fix the change and replay. If the recipe is out of date (a renamed command, a moved
  route, a changed fixture), fix the recipe and say so in the proof. Never loosen what a recipe
  expects so that a failing change passes.
- **The change adds behaviour the recipe doesn't exercise.** Exercise it as well, and add the
  step to the recipe if the next change to this feature should rerun it.
- **A bug fix.** Run the recipe's steps on the base branch's code first: they should fail there
  and pass on the fix. If they pass on both, they don't test the bug; add the step that does. The
  repository's verify skill may say how to swap the code in safely; otherwise check the base out
  in a separate worktree.

## 4. Record

For each behaviour under NO RECIPE that someone can observe, work out how to verify it, get it
passing, then record how. Step 3's rules for a failing step and for a bug fix apply here too. A
change with no behaviour of its own (docs, comments, a rename the compiler checks) needs no
recipe; say so in the proof.

- **One recipe per feature, not per change.** Name the file for the feature (`chat-messages.md`),
  not the ticket. If an existing recipe is close, add to its `covers` and steps instead of
  starting another.
- **Record only what you ran and saw pass** in this session, in the order you ran it.
- **It must replay from a fresh checkout.** Create data with a command or a committed fixture,
  never by hand. Save the scripts, steps files and fixtures the steps use in
  `.claude/skills/verify/recipes/<feature>/`, not in a scratch folder.
- **Steps that share state** (an env var, a running server) go in one script, and running it is
  the recipe's step.
- **If a test or end-to-end spec already exercises the feature**, the recipe is how to run it
  locally and what to look at. Don't rebuild it.
- **No secrets.** Say where a credential comes from (a command, an env var name), never its
  value.
- **Keep the dead ends**, one line each, so the next run doesn't repeat them.
- **`covers` is the feature's own code**, not shared code everything imports, or every change
  will replay the recipe.

`.claude/skills/verify/recipes/chat-messages.md`:

```markdown
---
description: A viewer sends a chat message and other viewers see it in the chat panel
covers:
  - "src/chat/**"
  - "src/panels/ChatPanel/**"
---

# Chat messages

## Setup
What must be running and what data must exist, as commands.

## Steps
1. `<command>`: what it does. Expect: <the output or screen that proves it>.

## Gotchas
- <a dead end, and what works instead>
```

## 5. Proof

End with the proof. If the repository's verify skill defines a report, use it and add the
`Recipes` line; otherwise:

```
Verified: <the behaviour, in the user's terms>
Recipes: <recipe> -> replayed | recorded | updated (<why>)
Evidence: <step or command> -> <what it printed or showed>, one line each; screenshots by path
Not verified: <what, and why>
```

The pre-PR gate looks for the `Recipes:` line at the start of a line of the PR description. When
nothing on the branch changes behaviour someone can observe, write `Recipes: none (<why>)`.

A check you could not run is `Not verified`, with the reason. Never report it as passed, and
never swap in a weaker check without saying so.

The proof goes in the PR description: under the template's verification heading if it has one
(such as `## How did you verify it:`), otherwise under `## Proof`. If the work is tracked in an
issue that asks for proof, put it there too. Commit new and changed recipes with the change.
