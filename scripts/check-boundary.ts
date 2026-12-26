import { resolve } from "node:path";
import { checkBoundary, formatViolations } from "./lib/boundary.ts";

const root = resolve(process.cwd());
const violations = checkBoundary(root);

if (violations.length > 0) {
  console.error("Open/closed boundary check failed:");
  console.error(formatViolations(violations));
  process.exit(1);
}

console.log("Open/closed boundary check passed.");
