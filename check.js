// Pure functions: run history in, marks out. No network, no files, no model.

export const OFFER =
  "Want each run checked before you pay for it? A checked, cheaper route is planned, not open yet: https://p-not-np.app/checked-runs/";

const PAGE = 200; // the most the Gateway gives at once
const CUT_AT = 2000; // the Gateway stores at most this much of an agent's answer, and "…" in place of the rest
const COMMAND_LIMIT = 16_777_216; // bytes OpenClaw keeps of a command's output, unless the job says otherwise
const LISTED = 5; // marked runs shown per job

// A habit of the job: at least 3 runs, and 3 for every one that is different. Only then is the different one marked.
const usually = (yes, no) => yes >= 3 && yes >= 3 * no;

// How the job shows the habit: in all its runs, or in those before the last unbroken row of different ones. A job that stopped
// working stays marked that way. A row no longer than an earlier one does not count: such pauses belong to the job.
// "kinds" are in the order of time. Runs of no kind say nothing about it, so they neither end a row nor belong to it.
function habit(yes, no, kinds) {
  if (usually(yes, no)) return "nearly all other runs of this job";
  const told = kinds.filter(Boolean);
  const before = told.slice(0, told.findLastIndex((kind) => kind !== "different") + 1);
  const good = before.filter((kind) => kind === "usual").length;
  let row = 0;
  let longest = 0;
  for (const kind of before) longest = Math.max(longest, (row = kind === "usual" ? 0 : row + 1));
  return usually(good, before.length - good) && told.length - before.length > longest ? "nearly all runs of this job before" : undefined;
}

// With best-effort delivery OpenClaw calls the run succeeded although the result never arrived
const isLost = ({ completionStatus: completion, deliveryStatus: delivery, deliverySuppressionReason: held }) =>
  completion === "failed" || (completion === "succeeded" && delivery === "not-delivered" && !held);
const arrived = ({ completionStatus: completion, deliveryStatus: delivery, deliverySuppressionReason: held }) =>
  completion === "succeeded" && !held && ["delivered", "not-requested"].includes(delivery);
const isOnPurpose = (run) => ["silent", "heartbeat"].includes(run.deliverySuppressionReason);
const saysNothing = (run) => run.status !== "ok" || run.triggerFired === false || isLost(run);

// Only a run that shows the job at work is "usual" or a "pause", and so ends a row
function speaking({ run, text, form: shape }) {
  if (saysNothing(run)) return undefined;
  if (isOnPurpose(run) || run.result) return "pause"; // the agent said that there is nothing, or left a note
  if (arrived(run) && (shape || (!text && run.deliveryStatus === "delivered"))) return "usual"; // without a text: a picture, for example
  return !text && (run.deliverySuppressionReason === "empty" || run.deliveryStatus === "not-requested") ? "different" : undefined;
}

function givingJson({ run, form: shape }) {
  if (saysNothing(run) || isOnPurpose(run)) return undefined;
  if (shape === "text") return "different";
  return shape === "json" && arrived(run) ? "usual" : undefined;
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
  const body = (/^```\w*\s*\n([\s\S]*?)\n?```$/.exec(text)?.[1] ?? text).trim();
  // A new value starts at the beginning of a line
  if (!parses(body) && !body.split(/\n(?![\s}\]])/).every(parses)) return "text";
  return /^[{[]/.test(body) ? "json" : "value";
}

function parses(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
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
      return { run, text, note, form: text && hasResult && !note && run.status === "ok" ? (isCut(run, text, job.payload) ? "cut" : form(text)) : undefined };
    });
    const byTime = ended.toSorted((a, b) => startOf(a.run) - startOf(b.run)); // the Gateway gives the newest first
    const number = (test) => ended.filter(test).length;
    const usuallyJson = habit(number((one) => one.form === "json"), number((one) => one.form === "text"), byTime.map(givingJson));
    const usuallySpeaks = habit(number((one) => one.form), number((one) => !one.text && one.run.status === "ok"), byTime.map(speaking));
    return { name, runs: ended.map((one) => judge(one, { hasResult, usuallyJson, usuallySpeaks })) };
  });
}

// "ok" only where OpenClaw's record shows it. test/check.test.js has a table of every record a finished run can have.
function judge({ run, text, form: shape, note }, { hasResult, usuallyJson, usuallySpeaks }) {
  const mark = (state, reason) => ({ at: startOf(run), state, reason });
  const { status, deliveryStatus: delivery, deliverySuppressionReason: held } = run;
  if (status === "error") return mark("failed", run.error || "the run ended with an error");
  // A skipped run carries the delivery of the run before it
  if (status !== "ok" || run.triggerFired === false) return mark("not judged");
  if (isLost(run)) return mark("failed", `the result was not delivered${run.deliveryError ? `: ${run.deliveryError}` : ""}`);
  if (isOnPurpose(run) || run.result?.outcome === "no_change") return mark("ok"); // silent on purpose
  if (!hasResult || note || shape === "cut") return mark("not judged");
  if (shape === "text" && usuallyJson) return mark("malformed", `not valid JSON, while ${usuallyJson} gave valid JSON`);
  if (text) return mark(arrived(run) ? "ok" : "not judged");
  // Something may have been sent that is not stored, such as a picture
  if (held !== "empty" && delivery !== "not-requested") return mark("not judged");
  // Without a delivery OpenClaw stores the same for "nothing to report" and for no answer at all
  return usuallySpeaks ? mark("empty", `no output, while ${usuallySpeaks} had some`) : mark("silent");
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
