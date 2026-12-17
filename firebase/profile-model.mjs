import { REPORT_BARANGAYS } from './report-model.mjs';

export function buildResidentProfileUpdate(input) {
    if (!input || typeof input !== 'object') throw new Error('Enter a valid profile.');
    const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
    const homeBarangay = input.homeBarangay;
    if (!fullName || fullName.length > 200) throw new Error('Enter a name up to 200 characters.');
    if (!REPORT_BARANGAYS.includes(homeBarangay)) throw new Error('Choose a barangay from the list.');
    return { fullName, homeBarangay };
}
