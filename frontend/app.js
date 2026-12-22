const API_BASE = '/api/todos';

const state = {
  items: [],
  counts: { total: 0, active: 0, completed: 0 },
  filter: {
    status: 'all',
    priority: 'all',
    sort: 'created',
    q: '',
  },
  editingId: null,
  loading: false,
};

const els = {
  summaryText: document.getElementById('summaryText'),
  themeToggle: document.getElementById('themeToggle'),
  addForm: document.getElementById('addForm'),
  todoTitle: document.getElementById('todoTitle'),
  todoPriority: document.getElementById('todoPriority'),
  todoDueDate: document.getElementById('todoDueDate'),
  todoNotes: document.getElementById('todoNotes'),
  addBtn: document.getElementById('addBtn'),
  errorBanner: document.getElementById('errorBanner'),
  errorText: document.getElementById('errorText'),
  retryBtn: document.getElementById('retryBtn'),
  tabs: Array.from(document.querySelectorAll('.tab')),
  countAll: document.getElementById('countAll'),
  countActive: document.getElementById('countActive'),
  countCompleted: document.getElementById('countCompleted'),
  searchInput: document.getElementById('searchInput'),
  priorityFilter: document.getElementById('priorityFilter'),
  sortSelect: document.getElementById('sortSelect'),
  todoList: document.getElementById('todoList'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyCopy: document.getElementById('emptyCopy'),
  listFooter: document.getElementById('listFooter'),
  clearCompletedBtn: document.getElementById('clearCompletedBtn'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
let searchTimer = null;
let activeFetchId = 0;

function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2400);
}

function showError(message) {
  els.errorText.textContent = message;
  els.errorBanner.hidden = false;
}

function clearError() {
  els.errorBanner.hidden = true;
  els.errorText.textContent = '';
}

async function apiRequest(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(url, { ...options, headers });
  if (response.status === 204) return null;

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  }

  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }
  return data;
}

function todayIsoLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDueDate(isoDate, completed) {
  if (!isoDate) return null;
  const today = todayIsoLocal();
  const [y, m, d] = isoDate.split('-').map(Number);
  const label = new Date(y, m - 1, d).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });

  if (completed) {
    return { text: `Due ${label}`, cls: '' };
  }
  if (isoDate < today) {
    return { text: `Overdue · ${label}`, cls: 'overdue' };
  }
  if (isoDate === today) {
    return { text: 'Due today', cls: 'today' };
  }
  return { text: `Due ${label}`, cls: '' };
}

function priorityLabel(priority) {
  return priority === 'high' ? 'High' : priority === 'low' ? 'Low' : 'Medium';
}

function updateCounts() {
  const { total, active, completed } = state.counts;
  els.countAll.textContent = String(total);
  els.countActive.textContent = String(active);
  els.countCompleted.textContent = String(completed);

  if (total === 0) {
    els.summaryText.textContent = 'No tasks yet';
  } else {
    els.summaryText.textContent = `${active} left · ${completed} done`;
  }

  els.clearCompletedBtn.hidden = completed === 0;
  els.listFooter.hidden = total === 0;
}

function renderEmptyState() {
  const { status, priority, q } = state.filter;
  const hasFilters = status !== 'all' || priority !== 'all' || q.length > 0;

  if (state.items.length > 0) {
    els.emptyState.hidden = true;
    return;
  }

  els.emptyState.hidden = false;
  if (state.counts.total === 0) {
    els.emptyTitle.textContent = 'All clear';
    els.emptyCopy.textContent = 'Add your first task above to get started.';
  } else if (status === 'active' && !q && priority === 'all') {
    els.emptyTitle.textContent = 'All caught up';
    els.emptyCopy.textContent = 'Every task is completed.';
  } else if (hasFilters) {
    els.emptyTitle.textContent = 'No matching tasks';
    els.emptyCopy.textContent = 'Try adjusting your filters or search query.';
  }
}

function svgIcon(pathD, size = 15) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', pathD);
  svg.appendChild(path);
  return svg;
}

function renderEditRow(todo) {
  const li = document.createElement('li');
  li.className = 'todo-item editing';
  li.dataset.id = String(todo.id);

  const form = document.createElement('form');
  form.className = 'edit-form';

  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.value = todo.title;
  titleInput.maxLength = 200;
  titleInput.required = true;
  titleInput.setAttribute('aria-label', 'Edit task title');

  const notesInput = document.createElement('textarea');
  notesInput.rows = 2;
  notesInput.value = todo.notes || '';
  notesInput.maxLength = 1000;
  notesInput.placeholder = 'Optional notes…';
  notesInput.setAttribute('aria-label', 'Edit task notes');

  const row = document.createElement('div');
  row.className = 'edit-row';

  const left = document.createElement('div');
  left.className = 'edit-row-left';

  const prioSelect = document.createElement('select');
  prioSelect.setAttribute('aria-label', 'Edit task priority');
  for (const val of ['high', 'medium', 'low']) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = priorityLabel(val);
    if (todo.priority === val) opt.selected = true;
    prioSelect.appendChild(opt);
  }

  const dueInput = document.createElement('input');
  dueInput.type = 'date';
  dueInput.value = todo.dueDate || '';
  dueInput.setAttribute('aria-label', 'Edit due date');

  left.append(prioSelect, dueInput);

  const right = document.createElement('div');
  right.className = 'edit-row-right';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-secondary';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => {
    state.editingId = null;
    render();
  });

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Save';

  right.append(cancelBtn, saveBtn);
  row.append(left, right);
  form.append(titleInput, notesInput, row);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    if (!title) return;
    saveBtn.disabled = true;
    try {
      await apiRequest(`${API_BASE}/${todo.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title,
          notes: notesInput.value.trim(),
          priority: prioSelect.value,
          dueDate: dueInput.value || null,
        }),
      });
      state.editingId = null;
      await fetchTodos();
      showToast('Task updated');
    } catch (err) {
      showError(err.message);
      saveBtn.disabled = false;
    }
  });

  li.appendChild(form);
  queueMicrotask(() => {
    titleInput.focus();
    titleInput.setSelectionRange(titleInput.value.length, titleInput.value.length);
  });
  return li;
}

function renderTodoRow(todo) {
  if (state.editingId === todo.id) {
    return renderEditRow(todo);
  }

  const li = document.createElement('li');
  li.className = `todo-item${todo.completed ? ' completed' : ''}`;
  li.dataset.id = String(todo.id);

  const checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'check-btn';
  checkBtn.setAttribute('aria-label', todo.completed ? `Mark "${todo.title}" active` : `Mark "${todo.title}" complete`);
  checkBtn.appendChild(svgIcon('M5 12.5 10 17.5 19 7.5', 13));
  checkBtn.addEventListener('click', () => toggleTodo(todo));

  const body = document.createElement('div');
  body.className = 'todo-body';

  const title = document.createElement('div');
  title.className = 'todo-title';
  title.textContent = todo.title;
  title.addEventListener('dblclick', () => {
    state.editingId = todo.id;
    render();
  });
  body.appendChild(title);

  if (todo.notes) {
    const notes = document.createElement('p');
    notes.className = 'todo-notes';
    notes.textContent = todo.notes;
    body.appendChild(notes);
  }

  const meta = document.createElement('div');
  meta.className = 'todo-meta';

  const prio = document.createElement('span');
  prio.className = `pill pill-${todo.priority}`;
  prio.textContent = priorityLabel(todo.priority);
  meta.appendChild(prio);

  const due = formatDueDate(todo.dueDate, todo.completed);
  if (due) {
    const dueEl = document.createElement('span');
    dueEl.className = `pill pill-due${due.cls ? ` ${due.cls}` : ''}`;
    dueEl.textContent = due.text;
    meta.appendChild(dueEl);
  }

  body.appendChild(meta);

  const actions = document.createElement('div');
  actions.className = 'todo-actions';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'icon-btn small';
  editBtn.title = 'Edit task';
  editBtn.setAttribute('aria-label', `Edit "${todo.title}"`);
  editBtn.appendChild(svgIcon('M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z', 14));
  editBtn.addEventListener('click', () => {
    state.editingId = todo.id;
    render();
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'icon-btn small delete';
  deleteBtn.title = 'Delete task';
  deleteBtn.setAttribute('aria-label', `Delete "${todo.title}"`);
  deleteBtn.appendChild(svgIcon('M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6', 14));
  deleteBtn.addEventListener('click', () => deleteTodo(todo));

  actions.append(editBtn, deleteBtn);
  li.append(checkBtn, body, actions);
  return li;
}

function render() {
  els.todoList.textContent = '';
  const fragment = document.createDocumentFragment();
  for (const todo of state.items) {
    fragment.appendChild(renderTodoRow(todo));
  }
  els.todoList.appendChild(fragment);
  updateCounts();
  renderEmptyState();
}

async function fetchTodos() {
  const fetchId = ++activeFetchId;
  state.loading = true;
  const params = new URLSearchParams();
  params.set('status', state.filter.status);
  params.set('priority', state.filter.priority);
  params.set('sort', state.filter.sort);
  if (state.filter.q) {
    params.set('q', state.filter.q);
  }

  try {
    const data = await apiRequest(`${API_BASE}?${params.toString()}`);
    if (fetchId !== activeFetchId) return;
    state.items = data.items;
    state.counts = data.counts;
    clearError();
    render();
  } catch (err) {
    if (fetchId !== activeFetchId) return;
    showError(err.message);
  } finally {
    if (fetchId === activeFetchId) {
      state.loading = false;
    }
  }
}

async function addTodo(event) {
  event.preventDefault();
  const title = els.todoTitle.value.trim();
  if (!title) return;

  els.addBtn.disabled = true;
  try {
    await apiRequest(API_BASE, {
      method: 'POST',
      body: JSON.stringify({
        title,
        priority: els.todoPriority.value,
        dueDate: els.todoDueDate.value || null,
        notes: els.todoNotes.value.trim(),
      }),
    });

    els.todoTitle.value = '';
    els.todoNotes.value = '';
    els.todoDueDate.value = '';
    els.todoPriority.value = 'medium';
    if (state.filter.status === 'completed') {
      setStatusTab('active');
    } else {
      await fetchTodos();
    }
    showToast('Task added');
    els.todoTitle.focus();
  } catch (err) {
    showError(err.message);
  } finally {
    els.addBtn.disabled = false;
  }
}

async function toggleTodo(todo) {
  try {
    await apiRequest(`${API_BASE}/${todo.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: !todo.completed }),
    });
    await fetchTodos();
  } catch (err) {
    showError(err.message);
  }
}

async function deleteTodo(todo) {
  try {
    await apiRequest(`${API_BASE}/${todo.id}`, { method: 'DELETE' });
    if (state.editingId === todo.id) state.editingId = null;
    await fetchTodos();
    showToast('Task deleted');
  } catch (err) {
    showError(err.message);
  }
}

async function clearCompleted() {
  try {
    const result = await apiRequest(`${API_BASE}?status=completed`, { method: 'DELETE' });
    await fetchTodos();
    showToast(`Cleared ${result.deleted} completed ${result.deleted === 1 ? 'task' : 'tasks'}`);
  } catch (err) {
    showError(err.message);
  }
}

function setStatusTab(status) {
  state.filter.status = status;
  for (const tab of els.tabs) {
    const isActive = tab.dataset.status === status;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  }
  fetchTodos();
}

function toggleTheme() {
  const root = document.documentElement;
  const current = root.dataset.theme;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const effectiveDark = current ? current === 'dark' : prefersDark;
  const next = effectiveDark ? 'light' : 'dark';
  root.dataset.theme = next;
  try {
    localStorage.setItem('todo-theme', next);
  } catch (_) {}
}

// Event wiring
els.addForm.addEventListener('submit', addTodo);
els.themeToggle.addEventListener('click', toggleTheme);
els.retryBtn.addEventListener('click', fetchTodos);
els.clearCompletedBtn.addEventListener('click', clearCompleted);

for (const tab of els.tabs) {
  tab.addEventListener('click', () => setStatusTab(tab.dataset.status));
}

els.priorityFilter.addEventListener('change', () => {
  state.filter.priority = els.priorityFilter.value;
  fetchTodos();
});

els.sortSelect.addEventListener('change', () => {
  state.filter.sort = els.sortSelect.value;
  fetchTodos();
});

els.searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.filter.q = els.searchInput.value.trim();
    fetchTodos();
  }, 150);
});

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

  if (e.key === 'Escape') {
    if (state.editingId !== null) {
      state.editingId = null;
      render();
    } else if (document.activeElement === els.searchInput && els.searchInput.value) {
      els.searchInput.value = '';
      state.filter.q = '';
      fetchTodos();
    }
    return;
  }

  if (inInput || e.metaKey || e.ctrlKey || e.altKey) return;

  if (e.key === '/') {
    e.preventDefault();
    els.searchInput.focus();
  } else if (e.key.toLowerCase() === 'n') {
    e.preventDefault();
    els.todoTitle.focus();
  }
});

fetchTodos();
