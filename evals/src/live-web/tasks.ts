import { LIVE_WEB_SITES } from "./sites.js";
import { buildChineseWebTasks } from "./tasks-chinese.js";
import { buildDocsCommunityTasks } from "./tasks-docs.js";
import { buildEcommerceFormTasks } from "./tasks-ecommerce.js";
import type { LiveWebTask } from "./types.js";

export function buildLiveWebTasks(): LiveWebTask[] {
  const tasks = [...buildChineseWebTasks(), ...buildEcommerceFormTasks(), ...buildDocsCommunityTasks()];
  const siteIds = new Set(LIVE_WEB_SITES.map((site) => site.id));
  for (const task of tasks) {
    if (!siteIds.has(task.siteId)) {
      throw new Error(`Live-web task ${task.id} references unknown site ${task.siteId}`);
    }
    if (task.category === "multi-turn-chain" && (!task.steps || task.steps.length < 3)) {
      throw new Error(`Live-web chain ${task.id} must declare at least 3 steps`);
    }
  }
  return tasks;
}

export function selectLiveWebTasks(options: { smoke?: boolean; limit?: number | null } = {}): LiveWebTask[] {
  let tasks = buildLiveWebTasks();
  if (options.smoke) {
    tasks = tasks.filter((item) => item.category === "clean-en").slice(0, 12);
  }
  if (options.limit != null && options.limit > 0) {
    tasks = tasks.slice(0, options.limit);
  }
  return tasks;
}

export function countLiveWebTasksBySite(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const task of buildLiveWebTasks()) {
    counts[task.siteId] = (counts[task.siteId] ?? 0) + 1;
  }
  return counts;
}
