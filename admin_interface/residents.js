import { getServices } from '../firebase/client.js';
import { REPORT_BARANGAYS } from '../firebase/report-model.mjs';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js';
import { collection, doc, onSnapshot, orderBy, query } from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js';

const panel = document.getElementById('residentsPanel');
const feedback = document.getElementById('residentsFeedback');
const count = document.getElementById('residentsCount');
const list = document.getElementById('residentsList');
const empty = document.getElementById('residentsEmpty');
const search = document.getElementById('residentSearch');
const barangay = document.getElementById('residentBarangay');
const refresh = document.getElementById('residentsRefresh');
let auth, db, stopAuth, stopRole, stopResidents, generation = 0, residents = [], disposed = false;

for (const name of REPORT_BARANGAYS) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    barangay.append(option);
}

function notice(message, tone = '') {
    feedback.textContent = message;
    feedback.className = 'admin_notice' + (tone ? ` ${tone}` : '');
}
function clearResidents() {
    stopResidents?.();
    stopResidents = null;
    residents = [];
    list.replaceChildren();
    count.textContent = 'Resident details are hidden until admin access is confirmed.';
    panel.hidden = true;
}
function registrationDate(value) {
    const date = value?.toDate?.();
    return date && Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium' }).format(date)
        : 'Not available';
}
function render() {
    const term = search.value.trim().toLocaleLowerCase();
    const selectedBarangay = barangay.value;
    const matches = residents.filter(resident => {
        const haystack = `${resident.fullName || ''} ${resident.emailAddress || ''}`.toLocaleLowerCase();
        return (!term || haystack.includes(term)) && (!selectedBarangay || resident.homeBarangay === selectedBarangay);
    });
    list.replaceChildren();
    for (const resident of matches) {
        const row = document.createElement('tr');
        const identity = document.createElement('td');
        const name = document.createElement('strong');
        name.textContent = resident.fullName || 'Name unavailable';
        const email = document.createElement('span');
        email.className = 'employee_email';
        email.textContent = resident.emailAddress || 'Email unavailable';
        identity.append(name, email);
        const home = document.createElement('td');
        home.textContent = resident.homeBarangay || 'Not provided';
        const registered = document.createElement('td');
        registered.textContent = registrationDate(resident.dateRegistered);
        row.append(identity, home, registered);
        list.append(row);
    }
    count.textContent = `Showing ${matches.length} of ${residents.length} resident${residents.length === 1 ? '' : 's'}.`;
    empty.hidden = matches.length !== 0;
}
function loadResidents(user, epoch) {
    const valid = () => !disposed && epoch === generation && auth.currentUser?.uid === user.uid;
    stopResidents?.();
    residents = [];
    list.replaceChildren();
    count.textContent = 'Loading residents…';
    stopResidents = onSnapshot(query(collection(db, 'residents'), orderBy('fullName')), { includeMetadataChanges: true }, snapshot => {
        if (!valid()) return;
        residents = snapshot.docs.map(item => ({ ...item.data(), uid: item.id }));
        panel.hidden = false;
        render();
        notice(snapshot.metadata.fromCache ? 'Showing previously loaded resident data. Waiting for the latest list…' : 'Resident list is up to date.', snapshot.metadata.fromCache ? 'warning' : 'success');
    }, error => {
        if (!valid()) return;
        clearResidents();
        notice(['permission-denied', 'unauthenticated'].includes(error.code)
            ? 'Resident list access was denied. Confirm your admin access and retry.'
            : 'Unable to load residents. Check your connection and retry.', 'error');
    });
}
function refreshList() {
    if (!auth?.currentUser || !navigator.onLine) {
        notice('Reconnect to refresh the resident list.', 'warning');
        return;
    }
    const user = auth.currentUser;
    const epoch = generation;
    clearResidents();
    notice('Refreshing resident list…');
    // Recheck the active admin profile before opening a new resident query.
    stopRole?.();
    stopRole = onSnapshot(doc(db, 'admins', user.uid), { includeMetadataChanges: true }, profile => {
        if (disposed || epoch !== generation || auth.currentUser?.uid !== user.uid || profile.metadata.fromCache) return;
        const data = profile.exists() ? profile.data() : null;
        if (data?.role !== 'Admin' || data.active === false) {
            clearResidents();
            notice('Active admin access is required to view residents.', 'error');
            return;
        }
        loadResidents(user, epoch);
    }, () => {
        if (!disposed && epoch === generation) {
            clearResidents();
            notice('Unable to verify admin access. Reconnect and retry.', 'error');
        }
    });
}

search.addEventListener('input', render);
barangay.addEventListener('change', render);
refresh.addEventListener('click', refreshList);
getServices().then(services => {
    if (disposed) return;
    ({ auth, db } = services);
    stopAuth = onAuthStateChanged(auth, user => {
        const epoch = ++generation;
        stopRole?.(); stopRole = null;
        clearResidents();
        if (!user || user.isAnonymous) {
            notice('Sign in with an active admin account to view residents.', 'error');
            return;
        }
        notice('Checking admin access…', 'warning');
        stopRole = onSnapshot(doc(db, 'admins', user.uid), { includeMetadataChanges: true }, profile => {
            if (disposed || epoch !== generation || auth.currentUser?.uid !== user.uid || profile.metadata.fromCache) return;
            const data = profile.exists() ? profile.data() : null;
            if (data?.role !== 'Admin' || data.active === false) {
                clearResidents();
                notice('Active admin access is required to view residents.', 'error');
                return;
            }
            loadResidents(user, epoch);
        }, () => {
            if (!disposed && epoch === generation) {
                clearResidents();
                notice('Unable to verify admin access. Reconnect and retry.', 'error');
            }
        });
    });
}).catch(() => notice('Unable to connect to Firebase. Retry after checking the project configuration.', 'error'));
window.addEventListener('online', () => { if (!residents.length) refreshList(); });
window.addEventListener('pagehide', () => {
    disposed = true;
    ++generation;
    stopAuth?.(); stopRole?.(); stopResidents?.();
    residents = [];
});
