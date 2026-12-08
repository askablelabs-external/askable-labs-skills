# Askable Labs skills

Skills for people who author tasks with Askable Labs: engineers building agentic coding tasks, and accountants and finance experts building knowledge-work tasks.

| Plugin | Skill | Who it is for | What it does |
|---|---|---|---|
| `knowledge-work` | `author-task` | Accountants and finance experts | Works through a knowledge-work task with you, from the idea to the marking criteria, and uploads your files from your computer. You need no technical setup. |
| `agentic-coding` | `author-task` | Engineers | Connects your agent to Askable, sets up your task workspace, and walks you through each step from idea to closed task. Before you submit, it checks your work against what reviewers look for. |

## Knowledge work, for experts

You know your field; Claude knows how a task is put together. You decide the scenario, the request, the trap a careless analyst falls into, every figure and conclusion, and what would make you reject a piece of work. Claude asks the questions, drafts the marking criteria from your own finished answer, shows you every word it drafts for your approval, and uploads your files. It never makes up a figure.

### What you need

An Askable account that Askable has added to the knowledge-work project, and the Claude desktop app (Cowork) or Claude Code. Nothing else: no GitHub, no command line, no Node.js or Python, nothing to install besides the plugin. The first time the plugin starts on a computer, it downloads its file uploader (about 50 MB), once for each plugin version, so be online for that.

### Install in the Claude desktop app

1. Open **Customize**, then **Plugins**.
2. Select **Add marketplace** and enter `askablelabs-external/askable-labs-skills`.
3. Find **Askable Knowledge Work** and select **Install**.
4. Open **Customize**, then **Connectors**. Find **askable-labs** under the plugin, select **Connect**, and sign in with **Continue with Askable**, using the email you use for Askable.

### Install in Claude Code

```text
/plugin marketplace add askablelabs-external/askable-labs-skills
/plugin install knowledge-work@askable-labs
```

Then run `/mcp`, choose `plugin:knowledge-work:askable-labs`, select **Authenticate** and sign in.

### What to expect

Start a Cowork task and say "I want to write a knowledge-work task", or "let's carry on with my task". Claude checks your connection, finds where your task stands and continues from there, so you can stop at any point and come back. It goes through the agreement, your idea, the request, the files the worker is given, your finished answer, the marking criteria, where each figure comes from and why the task is hard, a preview of the task as the marker sees it, and finally submitting it.

Your files go straight from your computer to Askable. Claude can find them by name in your Desktop, Documents and Downloads folders, so you never need to type where a file is. If your computer asks whether Claude may access those folders, you can allow it. In Claude on the web, files are uploaded on your task's page in Askable Studio instead, and Claude gives you the link.

## Agentic coding, for engineers

Your ideas, the wrong fix and the checks are yours. The skill teaches, asks questions and handles the mechanics. It does not write the task for you.

### Install

#### Claude Code

```text
/plugin marketplace add askablelabs-external/askable-labs-skills
/plugin install agentic-coding@askable-labs
```

The plugin adds the `askable-labs` MCP server. Run `/mcp`, choose it, select **Authenticate**, then sign in with your Askable participant account. If you already added the server by hand, remove that copy (`claude mcp remove askable-labs`) so that only one is connected.

#### Codex

```bash
codex plugin marketplace add askablelabs-external/askable-labs-skills
codex plugin add agentic-coding@askable-labs
codex mcp add askable-labs --url https://spark.platform.askable.com/mcp/participant
codex mcp login askable-labs
```

#### Without the plugin

Copy `plugins/agentic-coding/skills/author-task/` into `~/.claude/skills/` (Claude Code) or `~/.agents/skills/` (Codex), and add the MCP server as shown in [setup](plugins/agentic-coding/skills/author-task/references/setup.md#connecting-to-askable).

### Use

```text
/agentic-coding:author-task
```

In Codex, use `$author-task`. You can also just say what you want, for example "I want to start a Frontier code task" or "my version came back too easy". The skill picks up your task wherever it stands.

### What you need

An Askable participant account that Askable has added to an agentic coding project, a GitHub account, Docker, `git`, Python 3, and Claude Code, Codex or OpenCode. The local difficulty test runs on your own model login, so it uses your API key or plan. [Setup](plugins/agentic-coding/skills/author-task/references/setup.md) has the details.

## Feedback

Askable maintains this repository and does not take outside pull requests or issues. For a question or a problem with a skill, ask in the Askable Labs Discord.

## Maintaining

Changes reach `main` through a pull request that passes `validate`. The repository is public, so keep it free of anything private: internal hostnames, links to internal tools, ticket numbers, names, emails, credentials, and reviewer internals beyond the published rubric. Limits, models and thresholds change, and the Askable MCP's `agentic_coding_docs` tool serves the current values, so do not copy them into a skill.

```bash
python3 -I scripts/validate.py
claude plugin validate . --strict
```

CI runs the first check. It also fails on any line that looks private.

The knowledge-work uploader is a small MCP server in `servers/kw-uploader`. Bun compiles it into a standalone program for macOS (Apple silicon and Intel), Windows and Linux, so experts install no runtime. The programs are too large to commit, so the workflow `kw-uploader` publishes them as assets of the release `knowledge-work-v<plugin version>`. The committed bundle `plugins/knowledge-work/kw-uploader.mcpb` holds a launcher for each system (`start.sh`, `start.ps1`) and `release.txt`, which names that release and pins each program's SHA-256. On its first start on a computer, the launcher downloads the program for it, checks it against its pin and caches it; later starts run the cached copy.

After changing the server, rebuild and commit the bundle, and bump the knowledge-work plugin version, because a published release never changes. CI fails when the bundle's launchers or pins no longer match the source, starts the launcher on each system with no Node.js on the PATH, and on `main` publishes the release for a new version. Until that run finishes, a few minutes after the merge, the uploader tells experts on the new version that it is not published yet.

```bash
cd servers/kw-uploader
npm ci
npm run typecheck && npm test && npm run test:bun
npm run build          # compiles dist/binaries and pins them in the bundle
npm run build:assets   # gzips them into dist/release, as the release publishes them
npm run smoke          # starts the bundle's launcher against dist/release with no Node.js on the PATH
```

Bun's output is reproducible for the same Bun version and host, so CI rebuilds on Apple silicon and compares the pins.

The uploader accepts only the Spark origin baked in when the bundle is built, never one from the environment or the model. To try the plugin against a test deployment, build an untracked dev copy whose connector and uploader point at it:

```bash
npm run build:dev-plugin -- --participant-url <participant MCP URL> --spark-origin <Spark origin>
```

It writes `servers/kw-uploader/.dev-plugin/knowledge-work/`, for `claude --plugin-dir`, and `knowledge-work.zip` beside it, for **Upload plugin** in the Claude desktop app. Both are git-ignored; `--out` writes them outside the repository instead. The dev uploader is never released: its launcher downloads it from the programs built beside the copy, so the copy works only on the computer that built it. Never commit a dev copy.
