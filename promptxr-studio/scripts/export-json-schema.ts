/** Write the scene format as JSON Schema, for tools that are not written in TypeScript. */
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { SCHEMA_VERSION, experienceSchema } from '../packages/schema/src/index.ts';

const file = new URL('../packages/schema/experience.schema.json', import.meta.url);
writeFileSync(file, `${JSON.stringify({ title: `PromptXR experience, schema version ${SCHEMA_VERSION}`, ...z.toJSONSchema(experienceSchema, { io: 'input' }) }, null, 1)}\n`);
console.log(`Wrote ${file.pathname}`);
