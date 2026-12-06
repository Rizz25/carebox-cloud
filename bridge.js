import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getDatabase, onChildAdded, push, ref, update, serverTimestamp } from 'firebase/database';
import { config } from './docs/firebase-config.js';
import { commandFields, eventChanges } from './carebox-api.js';

const { CAREBOX_URL, FIREBASE_EMAIL, FIREBASE_PASSWORD } = process.env;
if (!CAREBOX_URL || !FIREBASE_EMAIL || !FIREBASE_PASSWORD || config.apiKey.startsWith('YOUR_')) {
  throw new Error('Fill in .env and docs/firebase-config.js first.');
}
const device = new URL(CAREBOX_URL);
if (device.protocol !== 'http:' || device.username || device.password) throw new Error('Use the local HTTP URL from CareBox Serial Monitor.');
const app = initializeApp(config);
const { user } = await signInWithEmailAndPassword(getAuth(app), FIREBASE_EMAIL, FIREBASE_PASSWORD);
const db = getDatabase(app);
const root = ref(db, 'carebox/' + user.uid);
const commands = ref(db, 'carebox/' + user.uid + '/commands');
const events = ref(db, 'carebox/' + user.uid + '/events');
let previous;
let queue = Promise.resolve();

async function deviceRequest(path, fields) {
  const response = await fetch(new URL(path, device), {
    ...(fields ? { method: 'POST', body: new URLSearchParams(fields) } : {}),
    signal: AbortSignal.timeout(3000),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('CareBox rejected the request (' + response.status + ').');
  return response;
}

function eventUpdate(changes, event) {
  changes['events/' + push(events).key] = { ...event, at: serverTimestamp() };
}

async function applyCommand(key, command) {
  if (!command) return;
  const changes = { ['commands/' + key]: null };
  let message;
  try {
    const fields = commandFields(command);
    await deviceRequest(command.path, fields);
    const action = command.path === '/api/schedule'
      ? fields.remove === '1' ? 'Reminder deleted' : 'Reminder saved'
      : command.path === '/api/enabled' ? fields.enabled === '1' ? 'Compartment enabled' : 'Compartment disabled' : 'Clock synced';
    eventUpdate(changes, { action, ...(fields.box !== undefined ? { box: Number(fields.box) + 1 } : {}) });
  } catch (error) {
    message = error.message;
  }
  changes['results/' + key] = { ok: !message, ...(message ? { message } : {}), at: serverTimestamp() };
  await update(root, changes);
}

onChildAdded(commands, snap => {
  queue = queue.then(() => applyCommand(snap.key, snap.val())).catch(error => console.error('Command sync:', error.message));
}, error => console.error('Command listener:', error.message));

console.log('CareBox bridge running. Leave this terminal open.');
while (true) {
  const changes = {};
  try {
    const status = await (await deviceRequest('/api/status')).json();
    if (!Array.isArray(status.boxes) || status.boxes.length !== 3) throw new Error('Expected three compartments.');
    changes.state = { ...status, online: true, seenAt: serverTimestamp() };
    for (const event of eventChanges(previous, status)) eventUpdate(changes, event);
    await update(root, changes);
    previous = status;
  } catch (error) {
    console.error('CareBox status:', error.message);
    try { await update(root, { 'state/online': false }); }
    catch (cloudError) { console.error('Firebase:', cloudError.message); }
  }
  await new Promise(resolve => setTimeout(resolve, 1500));
}
