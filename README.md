# Run Check: which of your scheduled runs went wrong?

A scheduled run can end as `ok` and still give you nothing you can use. Run Check reads the run history of your OpenClaw and
marks the runs that failed, came back empty or came back malformed.

```bash
openclaw plugins install clawhub:@p-not-np/run-check
openclaw run-check
```

OpenClaw may ask you to confirm the installation.

```text
✗ Morning brief: 7 runs, 5 ok, 2 failed
    2026-12-28 07:00  FAILED  the result was not delivered: chat not found
    2026-12-25 07:00  FAILED  request timed out
✗ Price list as JSON: 7 runs, 6 ok, 1 malformed
    2026-12-27 06:00  MALFORMED  not valid JSON, while nearly all other runs of this job gave valid JSON
✓ Backup check: 7 runs, 7 ok
```

(An example, not real data.)

## What it marks

| Mark | When |
| --- | --- |
| Failed | The run ended with an error, or its result was not delivered |
| Empty | No output, although nearly all other runs of the same job had some |
| Malformed | Not valid JSON, although nearly all other runs of the same job gave valid JSON |

"Nearly all" means at least three runs, and three for each one that is different. If the job had that habit and its latest runs are all
different, more in a row than ever before, they stay marked until the earlier runs leave the history. This also happens when you change
on purpose what a job gives. A job without such a habit is never marked empty or malformed.

Other runs without output are counted as "silent" and not marked: many jobs speak only when there is something to report, and
OpenClaw does not always record whether that was so. What cannot be judged is counted as "not judged", never as "ok": for example
a skipped run, a result of which OpenClaw does not know whether it arrived, or an answer of which it stored only a part or a note.
Run Check cannot tell whether the content of an answer is right. OpenClaw keeps about 7 days of history, so it sees no more than that.

## What it does with your data

- It calls no model, so it costs nothing to run.
- It sends nothing anywhere: no text, no job names, no counts. It asks only your own OpenClaw Gateway, with the login your command line already has.
- It changes nothing. It reads the list of jobs and the run history.
- Run it yourself in a terminal. If you ask your agent to run it, your agent reads the output like that of any command.

ClawHub itself counts installs. [How to turn that off](https://docs.openclaw.ai/clawhub/telemetry).

The last line of the output links to a page about a checked route for scheduled jobs. That route is not open yet, and
Run Check works fully without it.

Needs a running Gateway, OpenClaw 2026.12.21 or later. Questions: hello@p-not-np.com
