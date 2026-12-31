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
    2026-12-27 06:00  MALFORMED  not valid JSON, while nearly all other comparable runs of this job gave valid JSON
✓ Backup check: 7 runs, 7 ok
```

(An example, not real data.)

## What it marks

| Mark | When |
| --- | --- |
| Failed | The run ended with an error, or its result was not delivered |
| Empty | No output, although nearly all other runs of the same job had some, or JSON with nothing in it (`[]` or `{}`), although nearly all others gave JSON with something in it |
| Malformed | Not valid JSON, although nearly all other runs of the same job gave valid JSON |

"Nearly all" means at least three runs, and three for each one that is different. Run Check looks first at all other runs of the job.
If they show no such habit, it looks at the runs before the latest ones: if those had it, and the latest are all different, more in a
row than ever before, they stay marked until the earlier runs leave the history. This also happens when you change on purpose what a
job gives. A job without such a habit is never marked empty or malformed.

Only comparable runs count, for the habit and against it:

- A run that ended with an error, was skipped or did not start is never comparable.
- For "no output", a run counts by whether it had any. Something sent of which no text is stored, such as a picture, is output. A run
  that was silent on purpose, or noted without a text that nothing changed, had none. Not comparable is a note in place of the answer,
  or a run without a text of which OpenClaw does not know whether something was sent.
- For "not valid JSON", only answers count: objects or lists against plain text. A single number or word in quotes is neither.
- For "JSON with nothing in it", every run counts in which no object or list had something in it, also one with plain text, a note or no
  output. Several values, one per line, are empty if each of them is. Not comparable is an answer of which only a part is stored.
- A result that was not delivered, or a text held back because the run was silent on purpose, counts like any other among all runs. It is
  left out where the reason says "before the last".

When in doubt, `[]` and `{}` are not marked.

An empty list can also be right, when there really was nothing. It is marked because an agent that could not read its source may
answer in the same way, and the run still ends as `ok`.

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
