// Pure functions: run history in, marks out. No network, no files, no model.

export const OFFER =
  "Want each run checked before you pay for it? A checked, cheaper route is planned, not open yet: https://p-not-np.app/checked-runs/";

const PAGE = 200; // the most the Gateway gives at once
const CUT_AT = 2000; // the Gateway stores at most this much of an agent's answer, and "…" in place of the rest
const COMMAND_LIMIT = 16_777_216; // bytes OpenClaw keeps of a command's output, unless the job says otherwise
const LISTED = 5; // marked runs shown per job

// With best-effort delivery OpenClaw calls the run succeeded although the result never arrived
const isLost = ({ completionStatus: completion, deliveryStatus: delivery, deliverySuppressionReason: held }) =>
  completion === "failed" || (completion === "succeeded" && delivery === "not-delivered" && !held);
const arrived = ({ completionStatus: completion, deliveryStatus: delivery, deliverySuppressionReason: held }) =>
  completion === "succeeded" && !held && ["delivered", "not-requested"].includes(delivery);
const isOnPurpose = (run) => ["silent", "heartbeat"].includes(run.deliverySuppressionReason);

// What a run had, for each kind of habit: true, false, or undefined if its record does not show it. This one answer counts for the
// habit and against it, in all its runs and in the order of time. "pause": without it, and still at work.
const HABITS = {
  output: {
    had({ run, text, note, form: shape }) {
      if (shape) return true;
      if (text) return undefined; // a note is not the answer
      if (note || isOnPurpose(run)) return false;
      if (arrived(run) && run.deliveryStatus === "delivered") return true; // a picture, for example
      return isLost(run) || run.deliverySuppressionReason === "empty" || run.deliveryStatus === "not-requested" ? false : undefined;
    },
    pause: ({ run }) => Boolean(run.result) || isOnPurpose(run),
  },
  json: {
    had: ({ form: shape }) => ({ json: true, text: false })[shape],
    pause: () => false,
  },
  // Whatever has no entries counts against it, also silence and plain text
  entries: {
    had: ({ form: shape, values }) => (shape === "cut" ? undefined : shape === "json" && values.some((value) => isObject(value) && !isBare(value))),
    pause: (one) => HABITS.entries.had(one) === false && !(one.form === "json" && one.values.every(isBare)),
  },
};

// At least 3 runs, and 3 for every one that is different. Only then is the different one marked.
function usually(kinds) {
  const yes = kinds.filter(({ had }) => had === true).length;
  return yes >= 3 && yes >= 3 * kinds.filter(({ had }) => had === false).length;
}

// The job shows the habit in all its runs, or in those before the last unbroken row of different ones. A job that stopped working
// stays marked that way. A row no longer than an earlier one does not count: such pauses belong to the job.
function habit(byTime, { had, pause }) {
  const ran = byTime.filter(({ run }) => run.status === "ok" && run.triggerFired !== false);
  if (usually(ran.map((one) => ({ had: had(one) })))) return "nearly all other comparable runs of this job";
  // A text that did not go out says nothing about when the job worked. A run that had something ends a row, and so does a pause
  const told = ran.filter(({ run }) => !isLost(run)).map((one) => {
    const own = isOnPurpose(one.run) && one.text ? undefined : had(one);
    return { had: own, ends: own || pause(one) };
  }).filter((kind) => kind.had !== undefined || kind.ends);
  const before = told.slice(0, told.findLastIndex(({ ends }) => ends) + 1);
  const last = told.length - before.length;
  let row = 0;
  const longest = Math.max(0, ...before.map((kind) => (row = kind.had ? 0 : row + 1)));
  if (!usually(before) || last <= longest) return undefined;
  return `nearly all comparable runs of this job before the last ${last === 1 ? "one" : last}`;
}

export async function readAll(call, method, key, params) {
  const found = [];
  for (let offset = 0; ; ) {
    const page = await call(method, { ...params, limit: PAGE, offset });
    found.push(...page[key]);
    if (!page.hasMore || !(page.nextOffset > offset)) return found;
    offset = page.nextOffset;
  }
}

// A command that also wrote to stderr is stored as "stdout: ... stderr: ...". Only stdout is its result.
function output(run, kind) {
  const text = (run.summary ?? "").trim();
  if (kind !== "command" || !text.startsWith("stdout:\n")) return text;
  const end = text.lastIndexOf("\n\nstderr:\n");
  return (end < 0 ? text : text.slice(0, end)).slice("stdout:\n".length).trim();
}

// Only a part is stored, so nothing can be said about its form. An agent's answer loses its end. A command keeps the end of its
// output and loses the beginning without a sign, so everything close to the limit counts, or it says which lines it saved.
function isCut(run, text, payload) {
  if (payload?.kind !== "command") return text.length >= CUT_AT && text.endsWith("…");
  const limit = payload.outputMaxBytes ?? COMMAND_LIMIT;
  return (run.summary ?? "").startsWith("action-required output preserved:\n") || new TextEncoder().encode(text).length >= limit * 0.9;
}

// "json" (objects or lists, also several one after the other), "value" (a number, a word in quotes, true, null: valid JSON, but
// also ordinary text), or "text"
export function form(text) {
  const values = valuesOf(text);
  if (!values) return "text";
  return isObject(values[0]) ? "json" : "value";
}

const isObject = (value) => typeof value === "object" && value !== null;
// "[]" or "{}". An agent whose source cannot be read may answer so, and say it nowhere else
const isBare = (value) => isObject(value) && !Object.keys(value).length;

function valuesOf(text) {
  const body = (/^```\w*\s*\n([\s\S]*?)\n?```$/.exec(text)?.[1] ?? text).trim();
  // One value, or several. A new one starts at the beginning of a line
  for (const parts of [[body], body.split(/\n(?![\s}\]])/)]) {
    try {
      return parts.map((part) => JSON.parse(part));
    } catch {}
  }
}

const startOf = (run) => run.runAtMs ?? run.ts;

export function check(jobs, runs) {
  const groups = new Map(jobs.map((job) => [job.id, { name: job.displayName || job.name, job, runs: [] }]));
  const seen = new Set(); // a run that ends while we read moves the pages, so one can come twice
  for (const run of runs) {
    const key = `${run.jobId} ${run.runId ?? ""} ${run.ts}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!groups.has(run.jobId)) groups.set(run.jobId, { name: `${run.jobName ?? run.jobId} (deleted)`, runs: [] });
    groups.get(run.jobId).runs.push(run);
  }
  return [...groups.values()].map(({ name, job, runs: own }) => {
    const kind = job?.payload?.kind;
    // For a job in the main session the history can hold the reminder itself, not a result
    const hasResult = ["agentTurn", "command", "script"].includes(kind) && job.sessionTarget !== "main";
    const ended = own.map((run) => {
      const text = output(run, kind);
      // Not the answer: a note the agent recorded about the run, or OpenClaw's own words for a run it did not start
      const note = Boolean(run.result) || (job?.payload?.skipIfScratchEmpty && text === "Automation scratch is explicitly empty");
      const shape = text && hasResult && !note && run.status === "ok" ? (isCut(run, text, job.payload) ? "cut" : form(text)) : undefined;
      return { run, text, note, form: shape, values: shape === "json" ? valuesOf(text) : [] };
    });
    const byTime = ended.toSorted((a, b) => startOf(a.run) - startOf(b.run)); // the Gateway gives the newest first
    const usual = Object.fromEntries(Object.entries(HABITS).map(([name, one]) => [name, habit(byTime, one)]));
    return { name, runs: ended.map((one) => judge(one, { hasResult, usual })) };
  });
}

// "ok" only where OpenClaw's record shows it. test/check.test.js has a table of every record a finished run can have.
function judge({ run, text, form: shape, note, values }, { hasResult, usual }) {
  const mark = (state, reason) => ({ at: startOf(run), state, reason });
  const { status, deliveryStatus: delivery, deliverySuppressionReason: held } = run;
  if (status === "error") return mark("failed", run.error || "the run ended with an error");
  // A skipped run carries the delivery of the run before it
  if (status !== "ok" || run.triggerFired === false) return mark("not judged");
  if (isLost(run)) return mark("failed", `the result was not delivered${run.deliveryError ? `: ${run.deliveryError}` : ""}`);
  if (isOnPurpose(run) || run.result?.outcome === "no_change") return mark("ok"); // silent on purpose
  if (!hasResult || note || shape === "cut") return mark("not judged");
  if (shape === "text" && usual.json) return mark("malformed", `not valid JSON, while ${usual.json} gave valid JSON`);
  if (shape === "json" && values.every(isBare) && usual.entries) return mark("empty", `JSON with nothing in it, while ${usual.entries} had something in it`);
  if (text) return mark(arrived(run) ? "ok" : "not judged");
  // Something may have been sent that is not stored, such as a picture
  if (held !== "empty" && delivery !== "not-requested") return mark("not judged");
  // Without a delivery OpenClaw stores the same for "nothing to report" and for no answer at all
  return usual.output ? mark("empty", `no output, while ${usual.output} had some`) : mark("silent");
}

// Names and errors come from elsewhere: no control characters may reach the terminal
const clean = (text, most) => {
  const line = String(text).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return line.length > most ? `${line.slice(0, most - 1)}…` : line;
};
const count = (number, what) => `${number} ${what}${number === 1 ? "" : "s"}`;
const MARKS = ["failed", "empty", "malformed"];

export function report(jobs) {
  const all = jobs.flatMap((job) => job.runs);
  const lines = [];
  if (!jobs.length) lines.push("No scheduled jobs found.");
  for (const job of jobs) {
    const bad = job.runs.filter((run) => MARKS.includes(run.state)).sort((a, b) => b.at - a.at);
    const number = (state) => job.runs.filter((run) => run.state === state).length;
    const parts = [count(job.runs.length, "run")];
    for (const state of ["ok", ...MARKS, "silent", "not judged"]) if (number(state)) parts.push(`${number(state)} ${state}`);
    lines.push(`${bad.length ? "✗" : number("ok") ? "✓" : "–"} ${clean(job.name, 60)}: ${parts.join(", ")}`);
    for (const run of bad.slice(0, LISTED)) {
      const time = new Date(run.at).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
      lines.push(`    ${time}  ${run.state.toUpperCase()}  ${clean(run.reason, 140)}`);
    }
    if (bad.length > LISTED) lines.push(`    and ${bad.length - LISTED} more`);
  }
  if (all.some((run) => run.state === "silent")) lines.push("", "Silent: no output is stored. It may have had nothing to report, or gave no answer. OpenClaw does not record which.");
  const marked = all.filter((run) => MARKS.includes(run.state)).length;
  lines.push(
    "",
    `${count(all.length, "run")} of ${count(jobs.length, "job")} read, ${marked} marked. OpenClaw keeps about 7 days.`,
    "This looks at whether a run finished, said something and kept its form. It cannot tell whether the content is right.",
    "",
    OFFER,
  );
  return lines.join("\n");
}
