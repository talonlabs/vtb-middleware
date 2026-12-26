import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGE_SPECS } from "./page-specs.js";
import { renderCorpusHtml } from "./render-html.js";
import { buildBenchmarkTasks } from "./tasks.js";
import type { BenchmarkTask, CorpusPage, CorpusPageSpec } from "./types.js";

const DATASET_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../datasets/web-corpus");

export function corpusRoot(): string {
  return DATASET_ROOT;
}

export function writeWebCorpus(root = DATASET_ROOT): { pageCount: number; taskCount: number } {
  mkdirSync(join(root, "pages"), { recursive: true });
  const pages = PAGE_SPECS.map((spec) => {
    const html = renderCorpusHtml(spec);
    writeFileSync(join(root, spec.file), html, "utf8");
    return {
      id: spec.id,
      title: spec.title,
      archetype: spec.archetype,
      variant: spec.variant,
      split: spec.split,
      file: spec.file,
      summary: spec.summary,
    };
  });
  const tasks = buildBenchmarkTasks();
  const manifest = {
    name: "vtb-web-corpus",
    pageCount: pages.length,
    corePageCount: pages.filter((page) => page.split === "core").length,
    heldOutPageCount: pages.filter((page) => page.split === "held-out").length,
    taskCount: tasks.length,
    pages,
  };
  writeFileSync(join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { pageCount: pages.length, taskCount: tasks.length };
}

export function loadWebCorpus(root = DATASET_ROOT): { pages: CorpusPage[]; tasks: BenchmarkTask[] } {
  const pages: CorpusPage[] = PAGE_SPECS.map((spec) => ({
    ...spec,
    html: readFileSync(join(root, spec.file), "utf8"),
  }));
  return { pages, tasks: buildBenchmarkTasks(PAGE_SPECS) };
}

export function loadPageHtml(spec: CorpusPageSpec, root = DATASET_ROOT): string {
  return readFileSync(join(root, spec.file), "utf8");
}
