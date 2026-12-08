# Connecting to Askable

The plugin brings two connectors:

- **askable-labs**: the expert's Askable account. It saves their task. It needs a one-time sign-in.
- **kw-uploader**: sends files from the expert's computer to their task, and finds files by name. It needs no sign-in. It runs only where Claude runs on the expert's own computer.

## When the Askable tools are missing

Tell the expert, in plain words, how to connect. Do not mention commands or settings files.

**In Claude Desktop (Cowork or chat):**

1. Open **Customize**, then **Connectors**.
2. Find **askable-labs**, listed under the Askable Knowledge Work plugin, and select **Connect**.
3. A browser page opens. Choose **Continue with Askable** and sign in with the email you use for Askable.
4. Come back to this conversation and say you're connected.

If Connect is greyed out, ask the expert to open a new Cowork task and try again from there. If it still will not connect, ask them to contact the Askable team.

**In Claude Code:** the expert types `/mcp`, chooses `plugin:knowledge-work:askable-labs`, selects **Authenticate** and signs in the same way.

There is no password or key to copy into the chat. If the expert offers one, tell them not to.

## When sign-in ends on an Askable page

- "This connection is for Askable participants": they signed in with a researcher login. Sign in with the participant account instead.
- "Your Askable account is not part of … project yet": Askable has not added them. Ask them to contact the Askable team who invited them.
- "Your Askable account cannot use this connection": their access has been withdrawn.
- Sign-in failed or expired: start again from Connectors, and finish in the same browser.

## When the uploader is missing

`find_files` and `upload_files` are not offered in Claude on the web or in the mobile app, and not in a Cowork session that runs in the cloud. Nothing needs fixing: files are uploaded on the task's page in Askable Studio instead, using the link `agentic_coding_get_task_draft` returns.

Where Claude runs on the expert's own computer, the uploader needs nothing installed. The first time it starts on a computer, it downloads itself (about 50 MB), once for each plugin version. On a slow or missing connection that first start can fail, and its tools are missing. Ask the expert to check they are online, then:

- **In Claude Desktop:** quit Claude and open it again, then start a new task.
- **In Claude Code:** type `/mcp`, choose `plugin:knowledge-work:kw-uploader` and select **Reconnect**. A download that was cut off carries on from where it stopped.

If the uploader still does not appear, use the task's Studio page link for this upload, and ask the expert to tell the Askable team.

When the computer asks whether Claude may access the Desktop, Documents or Downloads folder, the expert can allow it: the uploader reads file names there to find files, and sends only the files the expert chooses.
