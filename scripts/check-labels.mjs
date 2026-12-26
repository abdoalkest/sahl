/**
 * Every value the database can hold has words in the interface.
 *
 * A status or a document type that reaches a screen without a name prints its
 * raw enum: an admin reading "STUDENT_CARD" beside a student's name looks at a
 * half-translated product. That happened because three screens kept their own
 * copy of the names and one fell behind (deploy review, 25 Dec 2026).
 */
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const schema = read('apps/api/prisma/schema.prisma');
const verification = read('apps/web/src/lib/verificationCopy.ts');
const opsText = read('apps/web/src/lib/opsText.ts');

const enumMembers = (name) => {
  const block = new RegExp(`enum ${name} \\{([\\s\\S]*?)\\n\\}`).exec(schema);
  if (!block) throw new Error(`enum ${name} is not in the schema`);
  return block[1]
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^[A-Z][A-Z_0-9]*$/.test(line.split(/\s/)[0] ?? ''))
    .map((line) => line.split(/\s/)[0]);
};

const mapKeys = (source, name) => {
  const block = new RegExp(`(?:const|export const) ${name}[^=]*= \\{([\\s\\S]*?)\\n\\};`).exec(source);
  if (!block) throw new Error(`map ${name} not found`);
  return [...block[1].matchAll(/^\s{2}([A-Z][A-Z_0-9]*):/gm)].map((m) => m[1]);
};

const checks = [
  ['VerificationDocumentType', 'DOCUMENT_NAMES', verification],
  ['VerificationStatus', 'STATUS', verification],
  ['OrderStatus', 'ORDER', opsText],
  ['PropertyStatus', 'PROPERTY', opsText],
  ['HousingRequestStatus', 'HOUSING', opsText],
  ['RideBookingStatus', 'BOOKING', opsText],
];

const problems = [];
for (const [enumName, mapName, source] of checks) {
  const members = enumMembers(enumName);
  const keys = new Set(mapKeys(source, mapName));
  const missing = members.filter((member) => !keys.has(member));
  if (missing.length) problems.push(`${enumName} has no words in ${mapName}: ${missing.join(', ')}`);
}

if (problems.length) {
  console.error('Interface labels are incomplete:\n' + problems.map((line) => `  ${line}`).join('\n'));
  process.exit(1);
}
console.log(`labels ok: ${checks.length} enums fully named`);
