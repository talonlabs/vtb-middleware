import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SPA_PAGE_SPECS } from "./pages.js";
import { renderSpaHtml } from "./render.js";
import { buildSpaStressTasks } from "./tasks.js";
import type { SpaPage, SpaStressTask } from "./types.js";

const DATASET_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../datasets/spa-stress");

export function spaStressRoot(): string {
  return DATASET_ROOT;
}

export function writeSpaStressCorpus(root = DATASET_ROOT): { pageCount: number; taskCount: number } {
  mkdirSync(join(root, "pages"), { recursive: true });
  const pages = SPA_PAGE_SPECS.map((spec) => {
    const html = renderSpaHtml(spec);
    writeFileSync(join(root, spec.file), html, "utf8");
    return {
      id: spec.id,
      title: spec.title,
      archetype: spec.archetype,
      split: spec.split,
      file: spec.file,
      summary: spec.summary,
    };
  });
  const tasks = buildSpaStressTasks();
  const manifest = {
    name: "vtb-spa-stress",
    pageCount: pages.length,
    corePageCount: pages.filter((page) => page.split === "core").length,
    heldOutPageCount: pages.filter((page) => page.split === "held-out").length,
    taskCount: tasks.length,
    pages,
  };
  writeFileSync(join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { pageCount: pages.length, taskCount: tasks.length };
}

export function loadSpaStressCorpus(root = DATASET_ROOT): { pages: SpaPage[]; tasks: SpaStressTask[] } {
  const pages: SpaPage[] = SPA_PAGE_SPECS.map((spec) => ({
    ...spec,
    html: readFileSync(join(root, spec.file), "utf8"),
  }));
  return { pages, tasks: buildSpaStressTasks(SPA_PAGE_SPECS) };
}
