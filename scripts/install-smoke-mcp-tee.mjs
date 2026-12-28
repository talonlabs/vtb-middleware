import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

const logPath = process.env.VTB_MCP_STDOUT_LOG;
const command = process.argv[2];
const args = process.argv.slice(3);

if (!logPath || !command) {
  console.error("install-smoke MCP tee requires VTB_MCP_STDOUT_LOG and a command.");
  process.exit(1);
}

const child = spawn(command, args, {
  stdio: ["pipe", "pipe", "inherit"],
});

process.stdin.pipe(child.stdin);
child.stdout.on("data", (chunk) => {
  appendFileSync(logPath, chunk);
  process.stdout.write(chunk);
});
child.on("error", (error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
