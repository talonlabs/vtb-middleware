import { writeSpaStressCorpus } from "./corpus.js";

const result = writeSpaStressCorpus();
process.stdout.write(`Wrote ${result.pageCount} SPA stress pages and ${result.taskCount} tasks.\n`);
