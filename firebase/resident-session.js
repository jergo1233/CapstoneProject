import { readOffline, saveOffline, removeOffline } from './offline-cache.mjs';
import { getServices } from "./client.js";
import { getRoleProfile, logout, authMessage } from "./auth.js";
import { REPORT_BARANGAYS } from './report-model.mjs';
import { buildResidentProfileUpdate } from './profile-model.mjs';
import { doc, updateDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { onAuthStateChanged, reload, verifyBeforeUpdateEmail } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";

const container = document.querySelector(".app_container");
const status = document.getElementById("sessionStatus");
const message = document.getElementById("sessionMessage");
const retry = document.getElementById("sessionRetry");
const button = document.getElementById("residentLogout");
const card = document.querySelector('[data-fb-collection="residents"]');
const profileStatus = document.getElementById("profileStatus");
const profileMessage = document.getElementById("profileMessage");
const profileRetry = document.getElementById("profileRetry");
const editButton = document.getElementById('editProfileButton');
const editPanel = document.getElementById('editProfilePanel');
const editForm = document.getElementById('editProfileForm');
const emailForm = document.getElementById('editEmailForm');
const editFeedback = document.getElementById('editProfileFeedback');
const editName = document.getElementById('editFullName');
const editBarangay = document.getElementById('editHomeBarangay');
const editEmail = document.getElementById('editEmail');
const saveProfileButton = document.getElementById('saveProfileButton');
const sendEmailButton = document.getElementById('sendEmailVerificationButton');
const cancelEdit = document.getElementById('cancelProfileEdit');
let auth;
let unsubscribe;
let starting = false;
let activeUid = null;
let profileRequest = 0;
let loadingProfile = false;
let hasProfile = false;
let currentProfile = null;

for (const barangay of REPORT_BARANGAYS) {
    const option = document.createElement('option');
    option.value = barangay;
    option.textContent = barangay;
    editBarangay?.append(option);
}

function noticeTone(node, tone) {
    node.classList.remove('notice-pending', 'notice-success', 'notice-error', 'notice-info');
    node.classList.add('notice-' + tone);
}

function clearProfile() {
    if (!card) return;
    for (const field of ["fullName", "emailAddress", "homeBarangay"]) {
        card.querySelector(`[data-fb-field="${field}"]`).textContent = "";
    }
    card.querySelector(".profile_avatar").textContent = "…";
    hasProfile = false;
    currentProfile = null;
    if (editButton) editButton.disabled = true;
    if (editPanel) editPanel.hidden = true;
    editButton?.setAttribute('aria-expanded', 'false');
}

function showProfile(profile) {
    for (const field of ["fullName", "emailAddress", "homeBarangay"]) {
        card.querySelector(`[data-fb-field="${field}"]`).textContent = profile[field] || "Not provided";
    }
    const words = (profile.fullName || "").trim().split(/\s+/).filter(Boolean);
    const initials = words.length > 1 ? [words[0], words[words.length - 1]] : words;
    card.querySelector(".profile_avatar").textContent = initials.map(word => Array.from(word)[0]).join("").toUpperCase() || "?";
    hasProfile = true;
    currentProfile = { ...profile };
    if (editButton) editButton.disabled = !navigator.onLine;
}

async function loadProfile() {
    if (!card || !auth?.currentUser || loadingProfile) return;
    const user = auth.currentUser;
    const saved = readOffline(user.uid, 'profile');
    if (saved) showProfile(saved);
    if (!navigator.onLine) {
        noticeTone(profileStatus, 'pending');
        profileMessage.textContent = saved ? "Showing saved profile information. Reconnect to refresh." : "No profile saved in this session. Connect to load it.";
        profileStatus.hidden = false;
        return;
    }
    const request = ++profileRequest;
    loadingProfile = true;
    profileRetry.disabled = true;
    card.setAttribute("aria-busy", "true");
    if (!hasProfile) card.querySelector('[data-fb-field="fullName"]').textContent = "Loading profile…";
    try {
        await reload(user);
        const { db } = await getServices();
        await user.getIdToken(true);
        let profile = await getRoleProfile(user, "Resident");
        // Ignore a response for an account that has since signed out or changed.
        if (request !== profileRequest || auth.currentUser?.uid !== user.uid) return;
        if (!profile) {
            noticeTone(profileStatus, 'error');
            removeOffline(user.uid, "profile");
            clearProfile();
            profileMessage.textContent = "Your resident profile is unavailable. Retry or contact the project administrator.";
            profileStatus.hidden = false;
            return;
        }
        let emailSyncPending = false;
        if (user.emailVerified && user.email && user.email !== profile.emailAddress) {
            try {
                await updateDoc(doc(db, 'residents', user.uid), { emailAddress: user.email });
            } catch (error) {
                emailSyncPending = true;
                console.error('Verified resident email profile sync failed:', error.code || error.name);
            }
            // Firebase Auth is authoritative after verification. Keep the page usable
            // and retry the Firestore mirror on the next profile load if needed.
            profile = { ...profile, emailAddress: user.email };
        }
        showProfile(profile);
        saveOffline(user.uid, 'profile', Object.fromEntries(['fullName', 'emailAddress', 'homeBarangay'].map(field => [field, profile[field] || ''])));
        if (editName && document.activeElement !== editName) editName.value = profile.fullName || '';
        if (editBarangay && document.activeElement !== editBarangay) editBarangay.value = profile.homeBarangay || '';
        if (editEmail && document.activeElement !== editEmail) editEmail.value = profile.emailAddress || user.email || '';
        if (emailSyncPending) {
            noticeTone(profileStatus, 'pending');
            profileMessage.textContent = 'Your sign-in email was verified, but the profile could not sync yet. Reconnect and retry.';
            profileStatus.hidden = false;
        } else profileStatus.hidden = true;
    } catch (error) {
        if (request !== profileRequest || auth.currentUser?.uid !== user.uid) return;
        console.error("Resident profile loading failed:", error.code || error.name);
        const denied = ["permission-denied", "unauthenticated"].includes(error.code);
        if (denied) removeOffline(user.uid, "profile");
        if (denied || !hasProfile) clearProfile();
        noticeTone(profileStatus, 'error');
        profileMessage.textContent = denied
            ? "Unable to access your profile. Retry or contact the project administrator."
            : "Unable to load your profile. Check your connection and retry.";
        profileStatus.hidden = false;
    } finally {
        if (request === profileRequest) {
            loadingProfile = false;
            profileRetry.disabled = false;
            card.setAttribute("aria-busy", "false");
        }
    }
}

editButton?.addEventListener('click', () => {
    if (!currentProfile) return;
    const opening = editPanel.hidden;
    if (!opening) {
        editPanel.hidden = true;
        editButton.setAttribute('aria-expanded', 'false');
        return;
    }
    editName.value = currentProfile.fullName || '';
    editBarangay.value = currentProfile.homeBarangay || '';
    editEmail.value = auth?.currentUser?.email || currentProfile.emailAddress || '';
    editFeedback.hidden = true;
    editPanel.hidden = false;
    editButton.setAttribute('aria-expanded', 'true');
    editName.focus();
});
cancelEdit?.addEventListener('click', () => {
    editPanel.hidden = true;
    editButton?.setAttribute('aria-expanded', 'false');
    editButton?.focus();
});
editForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const user = auth?.currentUser;
    let changes;
    try { changes = buildResidentProfileUpdate({ fullName: editName.value, homeBarangay: editBarangay.value }); }
    catch (error) {
        editFeedback.textContent = error.message;
        editFeedback.hidden = false;
        return;
    }
    if (!user || !navigator.onLine) {
        editFeedback.textContent = 'Connect to the internet before saving profile changes.';
        editFeedback.hidden = false;
        return;
    }
    saveProfileButton.disabled = true;
    try {
        const { db } = await getServices();
        await updateDoc(doc(db, 'residents', user.uid), changes);
        if (auth.currentUser?.uid !== user.uid) return;
        const profile = { ...currentProfile, ...changes };
        showProfile(profile);
        saveOffline(user.uid, 'profile', Object.fromEntries(['fullName', 'emailAddress', 'homeBarangay'].map(field => [field, profile[field] || ''])));
        editFeedback.textContent = 'Your profile was updated.';
    } catch (error) {
        console.error('Resident profile update failed:', error.code || error.name);
        editFeedback.textContent = error.code === 'permission-denied'
            ? 'Profile updates are not available yet. Please retry later or contact the project administrator.'
            : 'Your profile could not be saved. Check your connection and retry.';
    } finally {
        editFeedback.hidden = false;
        saveProfileButton.disabled = false;
    }
});
emailForm?.addEventListener('submit', async event => {
    event.preventDefault();
    const user = auth?.currentUser;
    const email = editEmail.value.trim();
    if (!user || !email || email.length > 254) {
        editFeedback.textContent = 'Enter a valid email address.';
        editFeedback.hidden = false;
        return;
    }
    if (!navigator.onLine) {
        editFeedback.textContent = 'Connect to the internet before requesting an email change.';
        editFeedback.hidden = false;
        return;
    }
    if (email.toLowerCase() === (user.email || '').toLowerCase()) {
        editFeedback.textContent = 'That is already your sign-in email.';
        editFeedback.hidden = false;
        return;
    }
    sendEmailButton.disabled = true;
    try {
        const continueUrl = new URL('profile.html', window.location.href).href;
        await verifyBeforeUpdateEmail(user, email, { url: continueUrl, handleCodeInApp: false });
        if (auth.currentUser?.uid !== user.uid) return;
        editFeedback.textContent = 'Verification email sent. Your sign-in email will change after you open the link sent to the new address.';
    } catch (error) {
        console.error('Resident email verification request failed:', error.code || error.name);
        editFeedback.textContent = error.code === 'auth/requires-recent-login'
            ? 'For security, sign out and sign in again before requesting an email change.'
            : error.code === 'auth/email-already-in-use'
                ? 'That email is already connected to an account.'
                : error.code === 'auth/too-many-requests'
                    ? 'Too many requests. Please wait and try again.'
                    : 'Could not send the verification email. Check the address and your connection, then retry.';
    } finally {
        editFeedback.hidden = false;
        sendEmailButton.disabled = false;
    }
});

function handleSession(user) {
    if (activeUid !== user?.uid) {
        ++profileRequest;
        loadingProfile = false;
        clearProfile();
        if (editFeedback) editFeedback.hidden = true;
        if (profileStatus) profileStatus.hidden = true;
    }
    activeUid = user?.uid || null;
    if (!user || user.isAnonymous) {
        container.hidden = true;
        window.location.replace("signed-out.html");
        return;
    }
    // Authentication restores the session without a Firestore profile lookup.
    // Database rules enforce access to each page's data independently.
    container.hidden = false;
    status.hidden = true;
    if (button) button.disabled = false;
    if (editButton) editButton.disabled = false;
    if (card) void loadProfile();
}

async function startSession() {
    if (starting) return;
    starting = true;
    retry.disabled = true;
    try {
        ({ auth } = await getServices());
        unsubscribe?.();
        unsubscribe = onAuthStateChanged(auth, handleSession);
    } catch (error) {
        noticeTone(status, 'error');
        message.textContent = "Unable to restore your sign-in. Please retry.";
        status.hidden = false;
        console.error("Session restoration failed:", error.code || error.name);
    } finally {
        starting = false;
        retry.disabled = false;
    }
}

retry.addEventListener("click", startSession);
profileRetry?.addEventListener("click", loadProfile);
window.addEventListener("online", () => {
    if (editButton && currentProfile) editButton.disabled = false;
    if (card && !profileStatus.hidden) void loadProfile();
});
window.addEventListener("offline", () => {
    if (editButton) editButton.disabled = true;
    if (!card || !activeUid) return;
    noticeTone(profileStatus, 'pending');
    profileMessage.textContent = "Connection lost. Loaded profile information may be out of date.";
    profileStatus.hidden = false;
});
if (button) {
    button.addEventListener("click", async () => {
        button.disabled = true;
        try {
            await logout();
            container.hidden = true;
            window.location.replace("signed-out.html");
        } catch (error) {
            noticeTone(status, 'error');
            message.textContent = authMessage(error);
            status.hidden = false;
            button.disabled = false;
        }
    });
}
await startSession();
