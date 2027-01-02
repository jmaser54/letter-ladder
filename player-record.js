// Rebuilds a players/{uid} record that has gone missing. The game and profile
// pages both do it here, so they always reach the same answer.
//
// The missing record held the leaderboard setting, so whether the player had
// turned it off is worked out from what is left: turning it off hides every
// result they have. Any hidden result under this account's ID means off. None
// means it was never turned off. If that can't be established, this throws and
// nothing is written; the caller tries again later.
import { collection, doc, getDocsFromServer, limit, query, runTransaction, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { isSyntheticEmail } from "./email-crypto.js?v=4";

const LOOKUP_MS = 5000; // logging in waits for this, so it can't wait forever

async function hasHiddenResults(db, uid){
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('looking for hidden results took too long')), LOOKUP_MS); });
  try{
    const snap = await Promise.race([late,
      getDocsFromServer(query(collection(db, 'leaderboardEntries'), where('uid', '==', uid), where('visible', '==', false), limit(1)))]);
    if(snap.metadata.fromCache) throw new Error('offline'); // an empty cache isn't an empty history
    return !snap.empty;
  }finally{ clearTimeout(timer); }
}

// user: the signed-in Firebase user; only its ID says whose results these are.
// lastSeenOff: this device last saw the setting off.
// Returns { status, data }. status: 'backfilled' (rebuilt), 'exists' (it turned up
// meanwhile, and is used as it is) or 'missing' (no username is known here, so
// there is nothing to rebuild it from; data has only the setting).
export async function rebuildPlayer({ db, user, username, lastSeenOff }){
  const leaderboardVisible = !(lastSeenOff || await hasHiddenResults(db, user.uid));
  const name = (username || '').trim();
  if(!name){
    console.error('[leaderboard] players doc is missing and no username is known on this device - not recreated', user.uid);
    return { status: 'missing', data: { leaderboardVisible } };
  }
  const usernameLower = name.toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  const created = Date.parse(user.metadata && user.metadata.creationTime);
  const data = { username: name, usernameLower, createdAt: Number.isFinite(created) ? created : Date.now(), leaderboardVisible };
  // Synthetic sign-in address only. A real email can't be written here - it's
  // stored encrypted with the password, which isn't known here. login() adds it
  // when it is what triggered the rebuild; otherwise the player logs in with
  // their email address.
  const signInEmail = user.email || `${usernameLower}@players.letterladder.io`;
  if(isSyntheticEmail(signInEmail)) data.authEmail = signInEmail;
  else console.warn('[account] players doc recreated without its sign-in email (never stored readable)');
  // Only if it is still missing: another page or device may have saved one.
  const ref = doc(db, 'players', user.uid);
  return runTransaction(db, async tx => {
    const now = await tx.get(ref);
    if(now.exists()) return { status: 'exists', data: now.data() };
    tx.set(ref, data);
    return { status: 'backfilled', data };
  }).then(r => {
    if(r.status === 'backfilled') console.warn(`[leaderboard] players doc for "${name}" was missing - recreated with leaderboardVisible: ${leaderboardVisible}`);
    return r;
  });
}
