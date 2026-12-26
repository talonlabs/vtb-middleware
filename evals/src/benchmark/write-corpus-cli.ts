import { writeWebCorpus } from "./corpus.js";

const result = writeWebCorpus();
process.stdout.write(`Wrote ${result.pageCount} pages and ${result.taskCount} tasks.\n`);
