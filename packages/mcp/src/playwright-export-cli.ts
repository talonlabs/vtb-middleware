#!/usr/bin/env node
import { runPlaywrightExportCli } from "./playwright-export.js";

const result = runPlaywrightExportCli(process.argv.slice(2));
if (result.stdout) {
  process.stdout.write(result.stdout);
}
if (result.stderr) {
  process.stderr.write(result.stderr);
}
process.exit(result.exitCode);
