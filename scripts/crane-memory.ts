import { writeFileSync } from 'node:fs';
import { buildSculpt, memoryOf } from '../src/ui/buddy/sculpt';
import { CRANE } from '../src/lab/crane';

const memory = memoryOf(buildSculpt(CRANE));
writeFileSync(new URL('../src/lab/crane-memory.json', import.meta.url), JSON.stringify(memory) + '\n');
