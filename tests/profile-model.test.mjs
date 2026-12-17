import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResidentProfileUpdate } from '../firebase/profile-model.mjs';

test('resident profile updates trim a name and accept an approved barangay', () => {
    assert.deepEqual(buildResidentProfileUpdate({ fullName: '  Ana Reyes  ', homeBarangay: 'Dapawan' }), {
        fullName: 'Ana Reyes', homeBarangay: 'Dapawan',
    });
});

test('resident profile updates reject blank, oversized, or invalid values', () => {
    for (const input of [
        { fullName: '  ', homeBarangay: 'Dapawan' },
        { fullName: 'x'.repeat(201), homeBarangay: 'Dapawan' },
        { fullName: 'Ana Reyes', homeBarangay: 'Not a barangay' },
    ]) assert.throws(() => buildResidentProfileUpdate(input));
});
