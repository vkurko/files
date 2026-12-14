---
title: Install with an AI agent
description: Let an AI coding agent install the app on your server, following instructions written for it.
sidebar:
  label: With an AI agent
---

If you use an AI agent that can run commands, such as Claude Code, Codex or Gemini CLI, it can do the
installation for you. It reads [instructions written for agents](/files/agents/), looks at your actual
system and adapts the steps to it. That helps most on systems our guides haven't been tested on.

## What the agent needs

- **Access to the server**, usually over SSH from the computer where the agent runs. Check that
  `ssh you@your-nas` works first.
- **Answers from you:** which folder holds your photos, and whether the app may change files or should
  only show them.

If your NAS can only be managed through its web interface, the agent can't click through it. It can still
walk you through the steps one at a time.

## What to tell it

Paste this into the agent and edit the first line:

```text
Install {{NAME}} on my server (ssh alice@192.168.1.10).
Follow https://vkurko.github.io/files/agents/ and ask me before changing anything.
```

The instructions tell the agent to:

- ask before every step that changes something on your server;
- never change the ownership or permissions of your photo folder;
- leave your other containers, services and settings alone;
- not open the app to the internet.

Even so, read what it proposes before you agree. Agents make mistakes, and it's your server.

## When it's done

The agent gives you the app's address and the setup code from the log, and asks you to create the
administrator account right away. Do it before anything else.

:::tip[Did it work?]
A [star on GitHub]({{REPO}}) helps others find the project. If the app is useful to you, you can also
[become a sponsor]({{SPONSOR}}), with a one-time thank-you or a small monthly amount.
:::
