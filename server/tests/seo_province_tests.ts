import assert from 'node:assert/strict';
import { SEO_PROVINCES, getSeoProvince, normalizeSeoProvinceSlug, jobMatchesSeoProvince } from '../services/seoProvince';

assert.equal(SEO_PROVINCES.length, 6);
assert.equal(normalizeSeoProvinceSlug('Punjab'), 'punjab');
assert.equal(normalizeSeoProvinceSlug('KPK'), 'khyber-pakhtunkhwa');
assert.equal(normalizeSeoProvinceSlug('Khyber Pakhtunkhwa'), 'khyber-pakhtunkhwa');
assert.equal(normalizeSeoProvinceSlug('Khyber Pakhtunkhwa (KPK)'), 'khyber-pakhtunkhwa');
assert.equal(normalizeSeoProvinceSlug('AJK'), 'azad-kashmir');
assert.equal(normalizeSeoProvinceSlug('Azad Jammu & Kashmir'), 'azad-kashmir');
assert.equal(normalizeSeoProvinceSlug('Gilgit Baltistan'), 'gilgit-baltistan');
assert.equal(getSeoProvince('not-a-province'), undefined);
const punjab = getSeoProvince('punjab')!;
assert.equal(jobMatchesSeoProvince({ province: 'Punjab' }, punjab), true);
assert.equal(jobMatchesSeoProvince({ province: 'Sindh' }, punjab), false);
assert.equal(jobMatchesSeoProvince({ city: 'Lahore' }, punjab), false, 'City-only data must not be guessed as a province');
console.log('SEO province helper tests passed.');
