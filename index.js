import { addGatewayClientOptions, callGatewayFromCli } from "openclaw/plugin-sdk/gateway-runtime";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { check, readAll, report } from "./check.js";

const NAME = "run-check";
const DESCRIPTION = "Mark scheduled runs that were empty, failed or malformed";

export default definePluginEntry({
  id: NAME,
  name: "Run Check",
  description: DESCRIPTION,
  register(api) {
    api.registerCli(
      ({ program }) => {
        const command = program.command(NAME).description(DESCRIPTION);
        addGatewayClientOptions(command);
        command.action(async (options) => {
          // Two read methods of the user's own Gateway. There is no other connection in this plug-in.
          const call = (method, params) => callGatewayFromCli(method, options, params, { progress: false });
          try {
            const jobs = await readAll(call, "cron.list", "jobs", { includeDisabled: true });
            const runs = await readAll(call, "cron.runs", "entries", { scope: "all", view: "summary" });
            console.log(report(check(jobs, runs)));
          } catch (error) {
            console.error(`Could not read the scheduled jobs: ${error instanceof Error ? error.message : error}`);
            process.exitCode = 1;
          }
        });
      },
      { descriptors: [{ name: NAME, description: DESCRIPTION, hasSubcommands: false }] },
    );
  },
});
