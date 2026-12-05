import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BD_ADDRESS_DIRECTORY_COUNTS,
  BD_DIVISIONS,
  DISTRICT_ADDRESS_META,
  LOCATION_DIRECTORY,
  POST_CODE_INDEX,
  getAreasForGeo,
  getDistrictsByDivision,
  getDivisionForDistrict,
  getPostOfficesForGeo,
  lookupPostCode,
  normalizeDigitsForAddress,
  resolveDirectoryDefaultsForGeo,
  searchBangladeshAddresses,
} from './bd-address-directory';

test('directory covers all 8 divisions, 64 districts, and 557 post codes without courier fields', () => {
  assert.equal(BD_DIVISIONS.length, 8);
  assert.equal(BD_ADDRESS_DIRECTORY_COUNTS.divisions, 8);
  assert.equal(DISTRICT_ADDRESS_META.length, 64);
  assert.equal(BD_ADDRESS_DIRECTORY_COUNTS.districts, 64);
  assert.equal(POST_CODE_INDEX.length, 557);
  assert.equal(BD_ADDRESS_DIRECTORY_COUNTS.postCodes, 557);
  assert.ok(LOCATION_DIRECTORY.length >= 605);

  const totalDistrictsAcrossDivisions = BD_DIVISIONS.reduce(
    (sum, div) => sum + getDistrictsByDivision(div.id).length,
    0
  );
  assert.equal(totalDistrictsAcrossDivisions, 64);

  const rawSource = fs.readFileSync(new URL('./bd-address-directory.ts', import.meta.url), 'utf8');
  assert.equal(/courier_zone|default_charge_1kg_bdt|extra_kg_charge_bdt|delivery_eta_hours|courier_mapping/i.test(rawSource), false);
});

test('supports bilingual search, legacy spelling aliases, and Bangla digit post code lookup', () => {
  assert.equal(normalizeDigitsForAddress('১২৩০'), '1230');

  const uttaraResults = searchBangladeshAddresses('উত্তরা', { limit: 10 });
  assert.ok(uttaraResults.length > 0);
  assert.ok(uttaraResults.some((r) => r.districtId === 47));

  const postCodeBnResults = searchBangladeshAddresses('১২২৯', { limit: 5 });
  assert.ok(postCodeBnResults.length > 0);
  assert.equal(postCodeBnResults[0]?.postCode, '1229');

  const duResults = searchBangladeshAddresses('DU', { limit: 10 });
  assert.ok(duResults.some((r) => r.districtId === 47 && /Shahbagh|Dhaka University/i.test(`${r.upazilaNameEn} ${r.area}`)));

  const comillaResults = searchBangladeshAddresses('comilla', { limit: 5 });
  assert.ok(comillaResults.some((r) => /Cumilla/i.test(r.districtNameEn)));

  const ctgResults = searchBangladeshAddresses('chittagong', { limit: 5 });
  assert.ok(ctgResults.some((r) => /Chattogram/i.test(r.districtNameEn)));

  const lookedUp = lookupPostCode('১২০৯');
  assert.ok(lookedUp);
  assert.equal(lookedUp.postCode, '1209');
  assert.equal(lookedUp.districtId, 47);
});

test('cascading geo helpers return division, post offices, and areas cleanly', () => {
  const dhakaDiv = getDivisionForDistrict(47);
  assert.equal(dhakaDiv?.name_en, 'Dhaka');

  const defaults = resolveDirectoryDefaultsForGeo({
    districtId: 47,
    upazilaId: 5064, // Dhanmondi
  });
  assert.equal(defaults.divisionId, dhakaDiv?.id);
  assert.equal(defaults.districtId, 47);
  assert.equal(defaults.upazilaId, 5064);
  assert.match(defaults.postCode, /^\d{4}$/);
  assert.ok(defaults.area.length > 0);
  assert.ok(defaults.postOffice.length > 0);

  const areas = getAreasForGeo({ districtId: 47, upazilaId: 5064, postCode: defaults.postCode });
  assert.ok(areas.length > 0);

  const postOffices = getPostOfficesForGeo({ districtId: 47, upazilaId: 5064, postCode: defaults.postCode });
  assert.ok(postOffices.length > 0);
});

test('api-server and panchabindu copies of bd-address-directory stay identical', () => {
  const apiCopy = fs.readFileSync(new URL('./bd-address-directory.ts', import.meta.url), 'utf8');
  const webCopy = fs.readFileSync(
    new URL('../../../../../panchabindu/src/lib/geo/bd-address-directory.ts', import.meta.url),
    'utf8'
  );
  assert.equal(webCopy, apiCopy);
});
