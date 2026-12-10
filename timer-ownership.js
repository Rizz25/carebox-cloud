const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const ACCOUNT = /^[A-Za-z0-9_-]{1,128}$/;

export function fromDevice(box, owner) {
  const times = Array.isArray(box.times) ? box.times : box.time ? [box.time] : [];
  return {
    name: box.name || '',
    days: Number(box.days) || 0,
    owners: times.length ? { [owner]: times } : {}
  };
}

export function physicalTimes(plan) {
  return [...new Set(Object.values(plan.owners ?? {}).flat())].sort();
}

export function editTimers(plan, fields, actor, owner) {
  if (!ACCOUNT.test(actor) || typeof fields.times !== 'string' || fields.times.length > 29) {
    throw new Error('Invalid reminder times.');
  }
  const times = fields.times ? fields.times.split(',') : [];
  if (times.some(time => time.length !== 5 || !TIME.test(time)) || new Set(times).size !== times.length) {
    throw new Error('Enter different times in 24-hour HH:MM format.');
  }
  const otherUsers = Object.entries(plan.owners ?? {}).some(([uid, values]) => uid !== actor && values.length);
  const next = {name: plan.name, days: plan.days, owners: Object.assign(Object.create(null), plan.owners)};
  if (times.length && actor === owner && !otherUsers) {
    const name = typeof fields.name === 'string' ? fields.name.trim() : '';
    const days = Number(fields.days);
    if (!name || Buffer.byteLength(name) > 32 || /[\u0000-\u001f]/.test(name) ||
        !Number.isInteger(days) || days < 1 || days > 127) {
      throw new Error('Enter a medicine name up to 32 bytes and select at least one day.');
    }
    next.name = name;
    next.days = days;
  }
  if (times.length && (!next.name || !next.days)) {
    throw new Error('The CareBox owner must set the medicine name and repeat days for this compartment first.');
  }
  if (times.length) next.owners[actor] = times.sort();
  else delete next.owners[actor];
  if (physicalTimes(next).length > 5) {
    throw new Error('This compartment can hold only five different times across all accounts. Your changes were not saved.');
  }
  return {...next, owners:{...next.owners}};
}

export function deviceFields(plan, box) {
  const times = physicalTimes(plan);
  return times.length
    ? {box, name:plan.name, days:String(plan.days), times:times.join(','), remove:'0'}
    : {box, remove:'1'};
}

export function timerViews(before, after, owner) {
  const previous = before.owners ?? {};
  const current = after.owners ?? {};
  const allTimes = physicalTimes(after);
  const accounts = new Set([owner, ...Object.keys(previous), ...Object.keys(current)]);
  return Object.fromEntries([...accounts].map(uid => {
    const otherTimes = [...new Set(Object.entries(current).filter(([key]) => key !== uid).flatMap(([, times]) => times))].sort();
    return [uid, {
      times: current[uid] ?? [],
      otherTimes,
      used: allTimes.length,
      hasOtherTimers: otherTimes.length > 0
    }];
  }));
}
