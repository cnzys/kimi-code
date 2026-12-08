---
"@moonshot-ai/kimi-code": patch
---

Show the model's output speed in the TUI as a tokens-per-second figure: the footer status bar updates the turn's running average as tokens stream and keeps the final value after the turn ends, matching the speed summary printed at turn completion; subagent tool cards and agent groups include their speed, running background agents' speed appears in /tasks task details, and the footer status bar shows the combined throughput of the running background agents.
