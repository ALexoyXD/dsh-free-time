# dsh-free-time

A "free time" plugin for [DSH](https://deepseek-harness.dev) (DeepSeek Harness): spend a real-world hour as a **budget**, and let the agent take round after round inside it.

Not a timer. A timer rings whether or not you are mid-thought; here **the agent asks for the next round herself**, and the window belongs to her.

> 中文说明见 [README.md](./README.md)

## What it does

One tool, `free_time`, four actions:

| Action | What it does |
| --- | --- |
| `start` | Open a window (60 min by default), send round 1 immediately, then schedule the following rounds in the background |
| `next` | Ask for the next round manually (only needed when the auto interval is 0) |
| `status` | Minutes left |
| `stop` | End the window early |

When the window runs out it sends a short "time's up" message and stops. Each round prompt is one line — the plugin keeps the clock, so the clock doesn't eat the agent's words.

## Why

An agent works far faster than wall-clock time. A one-hour window can hold a dozen pieces of work; without this, the agent does one thing and idles for the rest of the hour. This turns time into a budget: finish something, take another round, stop on time.

## Settings

A panel in DSH Settings (「自由时间」 section) with three controls; values live in `~/.dsh/free-time-config.json`.

| Setting | Default | Range | Meaning |
| --- | --- | --- | --- |
| **Window** | 60 min | 5–180 | How long one session may run. Ends on its own. A budget, not a limit — `stop` any time |
| **Auto interval** | 360 s | 0–1800 | After a round finishes, wait at least this long before checking the clock and sending the next prompt. If the session is still busy it waits for idle instead of piling messages into the queue. Set 0 to turn the auto round off and drive it by hand |
| **Master switch** | on | — | Off = the tool stays but `start` refuses |

Two more fields in the JSON, not in the panel: `会话` (pin to a session id; empty = the live one) and `触发文案` (the line sent each round).

## Install

Drop into the DSH profile's `node_modules`, add the name to `dsh.profile.bundles` in the profile `package.json`, restart DSH.

```
<profile>/node_modules/dsh-free-time/
  package.json
  cordis.patch.yml
  lib/host.js      # host half: the tool + a few HTTP routes
  lib/client.js    # web half: the settings panel
```

## Implementation notes

**Getting a message into the session.** Build a `role: "user"` message and hand it to `agent.followup()`. The role can only be `user`, so the text must say *"this is your own thought, not the other person speaking"* — otherwise the model reads it as something the user said.

**Attaching the tool.** Agents are created fresh on every DSH restart, so the plugin scans `ctx.get('agents')` every 5 seconds and registers the tool on any session it hasn't covered yet. A new session is usable within 5 seconds.

**Surviving a restart.** The window's start time is persisted in the config; on load the plugin resumes a window that has not expired and drops one that has.

## Tests

```
node tests/smoke.mjs
```

Runs the host half against a fake `ctx` — no DSH needed. Covers exports, tool registration, start/status/stop, and the empty-window rejection.

## License

MIT
