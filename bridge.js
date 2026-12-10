import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { child, getDatabase, get, onChildAdded, push, ref, set, update, serverTimestamp } from 'firebase/database';
import { config } from './docs/firebase-config.js';
import { commandFields, eventChanges } from './carebox-api.js';
import { deviceFields, editTimers, fromDevice, physicalTimes, timerViews } from './timer-ownership.js';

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
const plans = ref(db, 'carebox/' + user.uid + '/timerPlans');
const pending = ref(db, 'carebox/' + user.uid + '/pendingTimers');
let previous;
let queue = Promise.resolve();
let activePlans;
let pendingMayExist = true;
let lastHealthyAt = Date.now();
let offlinePublished = false;
const OFFLINE_AFTER_MS = 20000;

async function deviceRequest(path, fields) {
  const response = await fetch(new URL(path, device), {
    ...(fields ? { method: 'POST', body: new URLSearchParams(fields) } : {}),
    headers: {Connection:'close'},
    signal: AbortSignal.timeout(fields ? 4500 : 4000),
    redirect: 'error'
  });
  if (!response.ok) throw new Error('CareBox rejected the request (' + response.status + ').');
  return response;
}

function eventUpdate(changes, event) {
  changes['events/' + push(events).key] = { ...event, at: serverTimestamp() };
}

async function deviceStatus() {
  const status = await (await deviceRequest('/api/status')).json();
  if (!Array.isArray(status.boxes) || status.boxes.length !== 3) throw new Error('Expected three compartments.');
  return status;
}

function writePlan(changes, box, before, after) {
  changes['timerPlans/' + box] = after;
  for (const [uid, view] of Object.entries(timerViews(before, after, user.uid))) {
    changes['myTimers/' + uid + '/' + box] = view;
  }
}

async function initializeTimers(status) {
  if (activePlans) return;
  if (!status.boxes.every(box => Array.isArray(box.times))) throw new Error('Install the multi-time ESP8266 sketch first.');
  const saved = (await get(plans)).val() ?? {};
  const changes = {};
  status.boxes.forEach((box, index) => {
    if (saved[index]) return;
    const plan = fromDevice(box, user.uid);
    writePlan(changes, String(index), {}, plan);
    saved[index] = plan;
  });
  if (Object.keys(changes).length) await update(root, changes);
  activePlans = saved;
}

function matchesDevice(plan, box) {
  const times = physicalTimes(plan);
  return Array.isArray(box.times) && box.times.join(',') === times.join(',') &&
    (!times.length || (box.name === plan.name && box.days === plan.days));
}

async function reconcileTimers(status) {
  let changed = false;
  for (const [box, plan] of Object.entries(activePlans)) {
    if (matchesDevice(plan, status.boxes[Number(box)])) continue;
    await deviceRequest('/api/schedule', deviceFields(plan, box));
    changed = true;
  }
  return changed ? deviceStatus() : status;
}

async function finishPending() {
  if (!pendingMayExist) return;
  const operation = (await get(pending)).val();
  if (!operation) {
    pendingMayExist = false;
    return;
  }
  const {box, key, plan} = operation;
  const before = (await get(child(plans, box))).val();
  const deviceBox = (await deviceStatus()).boxes[Number(box)];
  if (!matchesDevice(plan, deviceBox)) await deviceRequest('/api/schedule', deviceFields(plan, box));
  const changes = {
    pendingTimers: null,
    ['commands/' + key]: null,
    ['results/' + key]: {ok:true, at:serverTimestamp()}
  };
  writePlan(changes, box, before ?? {}, plan);
  eventUpdate(changes, {action: operation.action, box:Number(box) + 1});
  await update(root, changes);
  pendingMayExist = false;
  if (activePlans) activePlans[box] = plan;
}

async function applyCommand(key, command) {
  if (!command) return;
  await finishPending();
  if (!(await get(child(commands, key))).exists()) return;
  const changes = { ['commands/' + key]: null };
  let message;
  let staged = false;
  try {
    const fields = commandFields(command);
    if (command.path === '/api/schedule') {
      throw new Error('Refresh the dashboard to edit your own reminder times.');
    }
    if (command.path === '/api/personal-timers') {
      const actor = command.actor;
      if (typeof actor !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(actor) || !key.startsWith(actor + '_')) {
        throw new Error('Sign in again to edit your reminders.');
      }
      if (actor !== user.uid) {
        const publicBox = (await get(ref(db, 'publicCareBox'))).val();
        if (publicBox !== user.uid) {
          const assignment = await get(ref(db, 'boxAssignments/' + actor));
          if (assignment.val() !== user.uid) throw new Error('This account is not linked to this CareBox.');
        }
      }
      await initializeTimers(await deviceStatus());
      const before = (await get(child(plans, fields.box))).val();
      const plan = editTimers(before, fields, actor, user.uid);
      pendingMayExist = true;
      await set(pending, {box:fields.box, key, plan, action:fields.times ? 'Reminder saved' : 'Reminder deleted'});
      staged = true;
      await finishPending();
      return;
    }
    if (command.actor && command.actor !== user.uid) throw new Error('Only the CareBox owner can change this setting.');
    await deviceRequest(command.path, fields);
    const action = command.path === '/api/enabled'
      ? fields.enabled === '1' ? 'Compartment enabled' : 'Compartment disabled' : 'Clock synced';
    eventUpdate(changes, { action, ...(fields.box !== undefined ? { box: Number(fields.box) + 1 } : {}) });
  } catch (error) {
    if (staged) throw error;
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
    const recover = queue.then(async () => {
      await finishPending();
      const status = await deviceStatus();
      await initializeTimers(status);
      return reconcileTimers(status);
    });
    queue = recover.catch(() => {});
    const status = await recover;
    changes.state = { ...status, ownedTimers:true, online: true, seenAt: serverTimestamp() };
    for (const event of eventChanges(previous, status)) eventUpdate(changes, event);
    await update(root, changes);
    lastHealthyAt = Date.now();
    offlinePublished = false;
    previous = status;
  } catch (error) {
    console.error('CareBox status:', error.cause?.code ?? error.message);
    if (!offlinePublished && Date.now() - lastHealthyAt >= OFFLINE_AFTER_MS) {
      try {
        await update(root, { 'state/online': false });
        offlinePublished = true;
      } catch (cloudError) {
        console.error('Firebase:', cloudError.message);
      }
    }
  }
  await new Promise(resolve => setTimeout(resolve, 1500));
}
