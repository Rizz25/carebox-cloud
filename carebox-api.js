export function commandFields(command, now = Date.now()) {
  if (!Number.isFinite(command.at) || now - command.at > 60000 || command.at - now > 10000) {
    throw new Error('The request expired. Try again with the bridge online.');
  }
  const fields = command.fields ?? {};
  const { box, name, time, days, remove, enabled, seconds } = fields;
  if (command.path === '/api/clock' && /^\d{10}$/.test(seconds)) return { seconds };
  if (!/^[012]$/.test(box)) throw new Error('Invalid compartment.');
  if (command.path === '/api/enabled' && /^[01]$/.test(enabled)) return { box, enabled };
  if (command.path === '/api/schedule') {
    if (remove === '1') return { box, remove };
    if (remove === '0' && typeof name === 'string' && Buffer.byteLength(name.trim()) > 0 &&
        Buffer.byteLength(name.trim()) <= 32 && !/[\u0000-\u001f]/.test(name) &&
        /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) &&
        /^\d{1,3}$/.test(days) && Number(days) >= 1 && Number(days) <= 127) {
      return { box, name, time, days, remove };
    }
  }
  throw new Error('Invalid CareBox request.');
}

export function eventChanges(previous, current) {
  if (!previous) return [];
  const events = [];
  current.boxes.forEach((box, index) => {
    const old = previous.boxes[index];
    if (!old) return;
    if (old.open !== box.open) events.push({ box: index + 1, action: box.open ? 'Lid opened' : 'Lid closed' });
    if (old.status !== 'Reminder active' && box.status === 'Reminder active') {
      events.push({ box: index + 1, action: 'Alarm started' });
    }
  });
  return events;
}
