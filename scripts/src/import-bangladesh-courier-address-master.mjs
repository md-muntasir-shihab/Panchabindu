#!/usr/bin/env node
// Read-only importer for a Bangladesh courier address-master SQL dump.
// It deliberately parses only INSERT rows; CREATE/DROP/USE/SET SQL is never run.
// Existing district/upazila ids are never replaced or renumbered. Only locality
// suggestions that can be matched to the site's stable geography are emitted.
//
// Usage:
//   node scripts/src/import-bangladesh-courier-address-master.mjs <address-master.sql>

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const inputPath = process.argv[2];
if (!inputPath) throw new Error('Pass the Bangladesh courier address-master SQL path');
const sql = fs.readFileSync(inputPath, 'utf8');

function parseSqlValues(source) {
  const values = [];
  let value = '';
  let inString = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "'") {
      if (inString && source[index + 1] === "'") {
        value += "'";
        index += 1;
      } else {
        inString = !inString;
      }
    } else if (char === ',' && !inString) {
      values.push(value.trim());
      value = '';
    } else {
      value += char;
    }
  }
  if (inString) throw new Error('Unterminated SQL string in INSERT row');
  values.push(value.trim());
  return values;
}

function readRows(table) {
  const rows = [];
  const pattern = new RegExp(String.raw`INSERT\s+INTO\s+${table}\s+VALUES\s*\((.*?)\);`, 'gis');
  for (const match of sql.matchAll(pattern)) rows.push(parseSqlValues(match[1]));
  return rows;
}

function normalize(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .toLocaleLowerCase('en')
    .replace(/[’'`.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function parseGeography() {
  const source = fs.readFileSync(
    path.join(root, 'artifacts/panchabindu/src/lib/geo/bd-geocode.ts'),
    'utf8',
  );
  const upazilaSource = source.split('export const BD_UPAZILAS')[1]?.split('export const BD_GEO_COUNTS')[0];
  if (!upazilaSource) throw new Error('Could not read stable BD_UPAZILAS from bd-geocode.ts');
  const districts = [...source.matchAll(/\{ "id": (\d+), "division_id": (\d+), "name_en": "([^"]+)", "name_bn": "([^"]+)" \}/g)]
    .map((match) => ({ id: Number(match[1]), nameEn: match[3], nameBn: match[4] }));
  const upazilas = [...upazilaSource.matchAll(/\{ "id": (\d+), "district_id": (\d+), "name_en": "([^"]+)", "name_bn": "([^"]+)", "is_metropolitan_thana": (true|false) \}/g)]
    .map((match) => ({ id: Number(match[1]), districtId: Number(match[2]), nameEn: match[3], nameBn: match[4] }));
  if (districts.length !== 64 || upazilas.length !== 607) {
    throw new Error(`Unexpected canonical geography: ${districts.length} districts, ${upazilas.length} upazilas/thanas`);
  }
  return { districts, upazilas };
}

const { districts, upazilas } = parseGeography();
const districtLookup = new Map();
for (const district of districts) {
  districtLookup.set(normalize(district.nameEn), district);
  districtLookup.set(normalize(district.nameBn), district);
}
const districtAliases = new Map([
  ['comilla', 'Cumilla'], ['bogra', 'Bogura'], ['barisal', 'Barishal'],
  ['jessore', 'Jashore'], ['chittagong', 'Chattogram'], ['coxsbazar', "Cox's Bazar"],
]);
const sqlDistrictToApp = new Map();
for (const row of readRows('districts')) {
  const [id, , , , nameEn, nameBn] = row;
  const canonical = districtAliases.get(normalize(nameEn)) ?? nameEn;
  const district = districtLookup.get(normalize(canonical)) ?? districtLookup.get(normalize(nameBn));
  if (district) sqlDistrictToApp.set(Number(id), district);
}

const byDistrictAndName = new Map();
for (const upazila of upazilas) {
  for (const name of [upazila.nameEn, upazila.nameBn]) {
    byDistrictAndName.set(`${upazila.districtId}:${normalize(name)}`, [upazila.id]);
  }
}

// Previous spellings and address-master administrative groupings that map to
// a currently selectable parent. A value may intentionally resolve to more
// than one current thana when a former single town is now split in two.
const localityAliases = new Map([
  ['Bangra', ['Muradnagar']],
  ['Sonaimori', ['Sonaimuri']],
  ['Kotwali', ['Barisal Sadar']],
  ['Chittagong Port', ['Bandar (Chittagong Port)']],
  ['Jorargonj', ['Mirsharai']],
  ['Botiaghata', ['Batiaghata']],
  ['Zianagar', ['Indurkani']],
  ['South Sunamganj', ['Shantiganj']],
  ['Zindabazar', ['Kotwali']],
  ['Tongi', ['Tongi East', 'Tongi West']],
  ['Baidder Bazar', ['Sonargaon']],
  ['Mirpur', ['Mirpur Model']],
  ['Uttara', ['Uttara East', 'Uttara West']],
  ['Ashulia', ['Savar']],
  ['South Gafargaon', ['Gafargaon']],
]);

function resolveUpazilaTargets(sqlUpazila, appDistrict) {
  const [id, sqlDistrictId, , nameEn, nameBn] = sqlUpazila;
  const district = sqlDistrictToApp.get(Number(sqlDistrictId));
  if (!district || district.id !== appDistrict.id) return [];
  const exact = byDistrictAndName.get(`${district.id}:${normalize(nameEn)}`)
    ?? byDistrictAndName.get(`${district.id}:${normalize(nameBn)}`);
  if (exact) return exact;
  const aliases = localityAliases.get(nameEn) ?? localityAliases.get(nameBn) ?? [];
  return aliases.flatMap((name) => byDistrictAndName.get(`${district.id}:${normalize(name)}`) ?? []);
}

const sqlUpazilas = readRows('upazilas');
const sqlUpazilaTargets = new Map();
let unresolvedUpazilas = 0;
for (const row of sqlUpazilas) {
  const district = sqlDistrictToApp.get(Number(row[1]));
  const targets = district ? resolveUpazilaTargets(row, district) : [];
  if (targets.length) sqlUpazilaTargets.set(Number(row[0]), targets);
  else unresolvedUpazilas += 1;
}

const suggestions = new Map();
const normalizeSet = new Map();
let ignoredAreaRows = 0;
for (const row of readRows('areas')) {
  const [, sqlUpazilaId, , nameEn, , , , , , , active] = row;
  if (String(active).replace(/[()]/g, '') !== '1' || !nameEn.trim() || nameEn === 'NULL') {
    ignoredAreaRows += 1;
    continue;
  }
  const targets = sqlUpazilaTargets.get(Number(sqlUpazilaId));
  if (!targets?.length) {
    ignoredAreaRows += 1;
    continue;
  }
  for (const upazilaId of targets) {
    const normalized = normalize(nameEn);
    if (!normalized) continue;
    if (!suggestions.has(upazilaId)) {
      suggestions.set(upazilaId, []);
      normalizeSet.set(upazilaId, new Set());
    }
    const seen = normalizeSet.get(upazilaId);
    if (!seen.has(normalized)) {
      suggestions.get(upazilaId).push(nameEn.trim());
      seen.add(normalized);
    }
  }
}

const entries = [...suggestions.entries()].sort(([a], [b]) => a - b);
const body = [
  '// Generated by scripts/src/import-bangladesh-courier-address-master.mjs.',
  '// Area/locality suggestions only; postal-code and courier-routing values are intentionally excluded.',
  `// Source rows mapped to stable site geography: ${entries.reduce((sum, [, values]) => sum + values.length, 0)} unique suggestions.`,
  'export const COURIER_MASTER_AREA_SUGGESTIONS: Readonly<Record<number, readonly string[]>> = {',
  ...entries.map(([id, values]) => `  ${id}: ${JSON.stringify(values)},`),
  '} as const;',
  '',
].join('\n');

for (const relativePath of [
  'artifacts/api-server/imported/src/lib/geo/bd-courier-address-areas.ts',
  'artifacts/panchabindu/src/lib/geo/bd-courier-address-areas.ts',
]) {
  fs.writeFileSync(path.join(root, relativePath), body);
}

const mappedCount = sqlUpazilas.length - unresolvedUpazilas;
console.log(`Mapped ${mappedCount}/${sqlUpazilas.length} SQL upazilas to existing stable destinations.`);
console.log(`Added ${entries.reduce((sum, [, values]) => sum + values.length, 0)} locality suggestions across ${entries.length} destinations.`);
console.log(`Skipped ${ignoredAreaRows} inactive, unmapped, or empty area rows. No SQL was executed.`);
