import assert from 'node:assert/strict';
import {
  createRegistrationFingerprint,
  decryptSensitiveSmsPayload,
  encryptSensitiveSmsPayload,
  generatePhoneOtp,
  hashPhoneOtp,
  hashPhoneVerificationToken,
  safeEqualHex
} from '../services/phoneOtpSecurity';

const secret = 'test-only-secret-that-is-at-least-32-characters-long';

for (let i = 0; i < 100; i += 1) {
  const code = generatePhoneOtp();
  assert.match(code, /^\d{6}$/, 'OTP must always be six numeric digits');
}

const otp = '012345';
const challenge = 'a'.repeat(48);
const digest = hashPhoneOtp(challenge, otp, secret);
assert.match(digest, /^[a-f0-9]{64}$/);
assert.equal(digest.includes(otp), false, 'stored OTP digest must not contain the plaintext code');
assert.equal(safeEqualHex(digest, hashPhoneOtp(challenge, otp, secret)), true);
assert.equal(safeEqualHex(digest, hashPhoneOtp(challenge, '012346', secret)), false);
assert.equal(safeEqualHex(digest, hashPhoneOtp('b'.repeat(48), otp, secret)), false);
assert.equal(safeEqualHex('invalid', digest), false);

const registration = {
  name: ' Muhammad Ali ',
  email: 'ALI@EXAMPLE.COM ',
  password: 'a-long-password',
  phone: '03001234567',
  role: 'Job Seeker',
  companyName: ''
};
const equivalentRegistration = {
  ...registration,
  name: 'Muhammad Ali',
  email: 'ali@example.com',
  phone: '+923001234567'
};
assert.equal(
  createRegistrationFingerprint(registration, secret),
  createRegistrationFingerprint(equivalentRegistration, secret),
  'registration binding should normalize name/email/phone formatting'
);
assert.notEqual(
  createRegistrationFingerprint(registration, secret),
  createRegistrationFingerprint({ ...registration, password: 'different-password' }, secret),
  'registration binding must include the password'
);

const secretMessage = 'Your verification code is 123456.';
const encryptedMessage = encryptSensitiveSmsPayload(secretMessage, secret);
assert.equal(JSON.stringify(encryptedMessage).includes('123456'), false, 'sensitive OTP text must not be persisted in plaintext');
assert.equal(decryptSensitiveSmsPayload(encryptedMessage, secret), secretMessage, 'only the server should decrypt queued sensitive SMS content');
assert.throws(() => decryptSensitiveSmsPayload(encryptedMessage, 'wrong-secret-that-is-also-long-enough'), 'tampered or wrong-key payload must not decrypt');

const grant = 'c'.repeat(64);
assert.match(hashPhoneVerificationToken(grant), /^[a-f0-9]{64}$/);
assert.notEqual(hashPhoneVerificationToken(grant), grant, 'verification grant must be stored as a hash');

console.log('Phone OTP security helper tests passed.');
