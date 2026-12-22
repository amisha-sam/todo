const PRIORITIES = Object.freeze({
  high: 1,
  medium: 2,
  low: 3,
});

const PRIORITY_NAMES = Object.freeze({
  1: 'high',
  2: 'medium',
  3: 'low',
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUSES = new Set(['all', 'active', 'completed']);
const VALID_SORTS = new Set(['created', 'priority', 'due']);

export function priorityToInt(value) {
  if (typeof value !== 'string') return null;
  return PRIORITIES[value.trim().toLowerCase()] ?? null;
}

export function priorityToName(value) {
  return PRIORITY_NAMES[value] ?? 'medium';
}

function isValidCalendarDate(str) {
  if (!DATE_RE.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseTodoId(raw) {
  if (!/^\d+$/.test(String(raw))) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function parseListQuery(searchParams) {
  const status = (searchParams.get('status') || 'all').toLowerCase();
  const priorityRaw = (searchParams.get('priority') || 'all').toLowerCase();
  const sort = (searchParams.get('sort') || 'created').toLowerCase();
  const q = (searchParams.get('q') || '').trim().slice(0, 200);

  if (!VALID_STATUSES.has(status)) {
    return { error: 'Invalid status filter. Use all, active, or completed.' };
  }

  let priority = null;
  if (priorityRaw !== 'all') {
    priority = priorityToInt(priorityRaw);
    if (priority === null) {
      return { error: 'Invalid priority filter. Use all, high, medium, or low.' };
    }
  }

  if (!VALID_SORTS.has(sort)) {
    return { error: 'Invalid sort option. Use created, priority, or due.' };
  }

  return { value: { status, priority, sort, q } };
}

export function validateCreateTodo(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length === 0 || title.length > 200) {
    return { error: 'Title must be between 1 and 200 characters.' };
  }

  const notes = body.notes === undefined || body.notes === null
    ? ''
    : typeof body.notes === 'string'
      ? body.notes.trim()
      : null;
  if (notes === null || notes.length > 1000) {
    return { error: 'Notes must be a string up to 1000 characters.' };
  }

  const priority = body.priority === undefined
    ? PRIORITIES.medium
    : priorityToInt(body.priority);
  if (priority === null) {
    return { error: 'Priority must be high, medium, or low.' };
  }

  let dueDate = null;
  if (body.dueDate !== undefined && body.dueDate !== null && body.dueDate !== '') {
    if (typeof body.dueDate !== 'string' || !isValidCalendarDate(body.dueDate)) {
      return { error: 'dueDate must be a valid YYYY-MM-DD date.' };
    }
    dueDate = body.dueDate;
  }

  return { value: { title, notes, priority, dueDate } };
}

export function validateUpdateTodo(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }

  const value = {};

  if (body.title !== undefined) {
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (title.length === 0 || title.length > 200) {
      return { error: 'Title must be between 1 and 200 characters.' };
    }
    value.title = title;
  }

  if (body.notes !== undefined) {
    if (body.notes !== null && typeof body.notes !== 'string') {
      return { error: 'Notes must be a string up to 1000 characters.' };
    }
    const notes = (body.notes ?? '').trim();
    if (notes.length > 1000) {
      return { error: 'Notes must be a string up to 1000 characters.' };
    }
    value.notes = notes;
  }

  if (body.completed !== undefined) {
    if (typeof body.completed !== 'boolean') {
      return { error: 'completed must be a boolean.' };
    }
    value.completed = body.completed ? 1 : 0;
  }

  if (body.priority !== undefined) {
    const priority = priorityToInt(body.priority);
    if (priority === null) {
      return { error: 'Priority must be high, medium, or low.' };
    }
    value.priority = priority;
  }

  if (body.dueDate !== undefined) {
    if (body.dueDate === null || body.dueDate === '') {
      value.dueDate = null;
    } else if (typeof body.dueDate !== 'string' || !isValidCalendarDate(body.dueDate)) {
      return { error: 'dueDate must be a valid YYYY-MM-DD date or null.' };
    } else {
      value.dueDate = body.dueDate;
    }
  }

  if (Object.keys(value).length === 0) {
    return { error: 'At least one updatable field is required.' };
  }

  return { value };
}
