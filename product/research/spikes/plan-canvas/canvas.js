/*
 * A proof of concept of Plan's milestones as a canvas. Its records have the
 * API's fields (packages/shared/src/schemas/task.schema.ts); only a
 * milestone's x and y are new. See product/research/plan-canvas.md.
 */
{
  const $ = (id) => document.getElementById(id);
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const STATUSES = { todo: 'To do', doing: 'In progress', review: 'In review', done: 'Done' };
  const PRIORITIES = { '': 'None', urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };
  const ORDER = Object.keys(STATUSES);
  const NAME_MAX = 200;
  const TITLE_MAX = 500;
  const COLUMNS = 3;
  const SHOWN = 12;
  const SLOT = 800; // three columns and the gap to the next milestone
  const LOOSE = 'loose'; // the tasks with no milestone

  let plan = { milestones: {}, tasks: {} };
  const past = [];
  let future = [];
  let selected = null; // the open card's id
  let adding = null; // the milestone whose add line is open
  const unfolded = new Set();
  const view = { x: 0, y: 0, k: 1 };

  const day = (offset = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const readDay = (value) =>
    new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const milestones = () => Object.values(plan.milestones);
  const byRank = (a, b) =>
    ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.rank - b.rank || (a.id < b.id ? -1 : 1);
  const tasksOf = (id) =>
    Object.values(plan.tasks)
      .filter((task) => (task.milestoneId ?? LOOSE) === id)
      .sort(byRank);
  const overdue = (task) => task.status !== 'done' && task.dueDate && task.dueDate < day();

  /* ---- Storage: the artifact's database when there is one, else this browser ---- */
  const KEY = 'plan-canvas';
  let db = null;
  let saving = Promise.resolve();
  let failedSave = false;
  let ready = false; // nothing is edited before what was saved has been read

  function save(before) {
    if (!db) {
      try {
        localStorage.setItem(KEY, JSON.stringify(plan));
      } catch {
        say('Changes are not being saved: this browser refuses storage.');
      }
      return;
    }
    for (const kind of ['milestones', 'tasks']) {
      for (const id of new Set([...Object.keys(before[kind]), ...Object.keys(plan[kind])])) {
        const next = plan[kind][id];
        if (JSON.stringify(before[kind][id]) === JSON.stringify(next)) continue;
        saving = saving
          .then(() => (next ? db.doc(`${kind}/${id}`).set(next) : db.doc(`${kind}/${id}`).delete()))
          .catch(() => {
            if (!failedSave) say('The last change was not saved. Reload to see what was kept.');
            failedSave = true;
          });
      }
    }
  }

  async function load() {
    db = (await window.claude?.use?.('db')) ?? null;
    if (!db) {
      try {
        const saved = JSON.parse(localStorage.getItem(KEY));
        if (saved?.milestones && saved?.tasks) plan = saved;
      } catch {
        /* nothing readable was saved: start empty */
      }
      return;
    }
    const all = async (kind) => {
      const snap = await db.collection(kind).get();
      return Object.fromEntries(snap.docs.map((doc) => [doc.id, { ...doc.data(), id: doc.id }]));
    };
    const [ms, tasks] = await Promise.all([all('milestones'), all('tasks')]);
    plan = { milestones: ms, tasks };
  }

  /* ---- Changes: each is one step to undo ---- */
  function change(edit) {
    const before = plan;
    const next = structuredClone(plan);
    edit(next);
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    past.push(before);
    if (past.length > 100) past.shift();
    future = [];
    plan = next;
    save(before);
    draw();
  }

  function step(from, to) {
    if (!from.length) return;
    const before = plan;
    to.push(plan);
    plan = from.pop();
    if (!find(selected)) selected = null;
    save(before);
    hush();
    draw();
  }
  const undo = () => step(past, future);
  const redo = () => step(future, past);
  const find = (id) => plan.milestones[id] ?? plan.tasks[id];
  const nextRank = (tasks) => Math.max(0, ...Object.values(tasks).map((task) => task.rank)) + 1;

  function addMilestone(at) {
    if (!ready) return;
    const id = crypto.randomUUID();
    const last = milestones().at(-1);
    const right = Math.max(...milestones().map((m) => m.x), -SLOT) + SLOT;
    const spot = at ?? {
      x: right,
      y: Math.min(...milestones().map((m) => m.y), Number.MAX_SAFE_INTEGER),
    };
    if (!at && !last) spot.y = 0;
    selected = id;
    adding = null;
    change((next) => {
      next.milestones[id] = {
        id,
        name: 'New milestone',
        project: last?.project ?? '',
        startDate: null,
        targetDate: null,
        x: Math.round(spot.x),
        y: Math.round(spot.y),
      };
    });
    reveal(id);
    const name = $('f-name');
    name.focus();
    name.select();
  }

  function addTasks(milestoneId, text) {
    const titles = text
      .split('\n')
      .map((line) =>
        line
          .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
          .trim()
          .slice(0, TITLE_MAX),
      )
      .filter(Boolean);
    if (!titles.length) return;
    change((next) => {
      for (const title of titles) {
        const id = crypto.randomUUID();
        next.tasks[id] = {
          id,
          title,
          milestoneId,
          status: 'todo',
          rank: nextRank(next.tasks),
          notes: '',
          dueDate: null,
          priority: null,
          blockedReason: null,
        };
      }
    });
  }

  function setStatus(id, status) {
    change((next) => {
      const task = next.tasks[id];
      if (task.status === status) return;
      task.status = status;
      task.rank = nextRank(next.tasks);
      if (status === 'done') task.blockedReason = null; // as the API does
    });
  }

  function remove(id) {
    const milestone = plan.milestones[id];
    const kept = milestone ? tasksOf(id).length : 0;
    selected = null;
    change((next) => {
      if (!milestone) {
        delete next.tasks[id];
        return;
      }
      delete next.milestones[id];
      // Postgres does this through FK_task_goal's ON DELETE SET NULL.
      for (const task of Object.values(next.tasks))
        if (task.milestoneId === id) task.milestoneId = null;
    });
    const tail = kept
      ? ` ${kept === 1 ? 'Its task has' : `Its ${kept} tasks have`} no milestone now.`
      : '';
    say(`${milestone ? 'Milestone' : 'Task'} deleted.${tail}`, true);
    $('stage').focus();
  }

  function tidy() {
    const row = [...milestones()].sort(
      (a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || a.x - b.x,
    );
    change((next) => {
      for (const [i, m] of row.entries())
        Object.assign(next.milestones[m.id], { x: i * SLOT, y: 0 });
    });
    fit();
  }

  /* ---- Drawing ---- */
  const TICKS = {
    todo: '<circle cx="12" cy="12" r="8.5"/>',
    doing:
      '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" stroke="none"/>',
    review:
      '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5" fill="currentColor" stroke="none"/>',
    done: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>',
  };

  function taskCard(task) {
    const done = task.status === 'done';
    const meta = [];
    if (task.blockedReason)
      meta.push(`<span class="stuck">Blocked: ${esc(task.blockedReason)}</span>`);
    if (task.status === 'doing' || task.status === 'review')
      meta.push(`<span>${STATUSES[task.status]}</span>`);
    if (task.dueDate && !done)
      meta.push(
        overdue(task)
          ? `<span class="late">Overdue ${readDay(task.dueDate)}</span>`
          : `<span>${readDay(task.dueDate)}</span>`,
      );
    if (task.priority && !done) meta.push(`<span>${PRIORITIES[task.priority]}</span>`);
    return `<div class="task ${task.status}${selected === task.id ? ' on' : ''}" data-task="${esc(task.id)}">
      <button type="button" class="tick" data-act="tick" data-id="${esc(task.id)}" aria-label="${done ? 'Reopen' : 'Mark done'}: ${esc(task.title)}" title="${done ? 'Reopen' : 'Mark done'}"><svg aria-hidden="true" viewBox="0 0 24 24">${TICKS[task.status]}</svg></button>
      <button type="button" class="open" data-act="open" data-id="${esc(task.id)}"><span class="t">${esc(task.title)}</span>${meta.length ? `<span class="meta">${meta.join('')}</span>` : ''}</button>
    </div>`;
  }

  function taskColumns(id, tasks) {
    if (!tasks.length) return '';
    const shown = unfolded.has(id) || tasks.length <= SHOWN ? tasks : tasks.slice(0, SHOWN);
    const cols = Array.from({ length: Math.min(COLUMNS, tasks.length) }, () => []);
    for (const [i, task] of shown.entries()) cols[i % cols.length].push(taskCard(task));
    if (tasks.length > SHOWN)
      cols[shown.length % cols.length].push(
        `<button type="button" class="more" data-act="unfold" data-id="${esc(id)}">${shown.length < tasks.length ? `Show ${tasks.length - shown.length} more` : 'Show fewer'}</button>`,
      );
    return `<div class="stem"></div><div class="cols">${cols.map((c) => `<div class="col">${c.join('')}</div>`).join('')}</div>`;
  }

  function milestoneCard(m, tasks) {
    const done = tasks.filter((task) => task.status === 'done').length;
    const waiting = tasks.filter((task) => task.blockedReason || overdue(task)).length;
    const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
    const complete = tasks.length > 0 && done === tasks.length;
    const dates = [m.startDate, m.targetDate].filter(Boolean).map(readDay).join(' – ');
    const late = !complete && m.targetDate && m.targetDate < day();
    const meta = [
      m.project ? `<span>${esc(m.project)}</span>` : '',
      dates ? `<span class="${late ? 'late' : ''}">${late ? 'Overdue ' : ''}${dates}</span>` : '',
      waiting
        ? `<span class="stuck">${waiting} ${waiting === 1 ? 'needs' : 'need'} input</span>`
        : '',
    ].join('');
    const foot =
      adding === m.id
        ? `<input id="add" data-id="${esc(m.id)}" maxlength="${TITLE_MAX}" aria-label="New task in ${esc(m.name)}" placeholder="Task title, or paste a list" autocomplete="off">`
        : `<button type="button" data-act="add" data-id="${esc(m.id)}">Add task</button>`;
    return `<div class="ms${selected === m.id ? ' on' : ''}">
      <button type="button" class="open" data-act="open" data-id="${esc(m.id)}"><b>${esc(m.name)}</b>
        ${meta ? `<span class="meta">${meta}</span>` : ''}
        <span class="track${complete ? ' full' : ''}" style="display:block"><i style="width:${pct}%"></i></span>
        <span class="count"><span>${tasks.length ? `${done} / ${tasks.length} tasks` : 'No tasks'}</span>${tasks.length ? `<span>${pct}%</span>` : ''}</span>
      </button>
      <div class="foot">${foot}</div>
    </div>`;
  }

  function loosePlace() {
    const xs = milestones().map((m) => m.x);
    const ys = milestones().map((m) => m.y);
    return { x: xs.length ? Math.max(...xs) + SLOT : 0, y: ys.length ? Math.min(...ys) : 0 };
  }

  function draw() {
    const focused = document.activeElement;
    const back = focused?.closest('#world') && { act: focused.dataset.act, id: focused.dataset.id };
    const loose = tasksOf(LOOSE);
    const cluster = (id, at, html) =>
      `<div class="cluster" data-cluster="${esc(id)}" style="left:${Number(at.x)}px;top:${Number(at.y)}px">${html}</div>`;
    $('world').innerHTML =
      milestones()
        .sort((a, b) => a.x - b.x || a.y - b.y)
        .map((m) => {
          const tasks = tasksOf(m.id);
          return cluster(m.id, m, milestoneCard(m, tasks) + taskColumns(m.id, tasks));
        })
        .join('') +
      (loose.length
        ? cluster(
            LOOSE,
            loosePlace(),
            `<div class="loose"><b>No milestone</b><span>Drag a task onto a milestone to file it</span></div>${taskColumns(LOOSE, loose)}`,
          )
        : '');
    settle();
    const all = Object.values(plan.tasks);
    const count = milestones().length;
    $('empty').hidden = count + all.length > 0;
    $('sum').textContent = count
      ? `${count} ${count === 1 ? 'milestone' : 'milestones'} · ${all.filter((task) => task.status === 'done').length} / ${all.length} tasks done`
      : '';
    $('undo').disabled = !past.length;
    $('redo').disabled = !future.length;
    $('tidy').disabled = count < 2;
    drawPanel();
    if (adding && $('add')) $('add').focus({ preventScroll: true });
    else if (back) focusCard(back.id, back.act);
  }

  /** A milestone that grew never covers the one under it: the lower one is drawn further down. Its stored y stays. */
  function settle() {
    const boxes = [...document.querySelectorAll('.cluster')]
      .map((el) => ({
        el,
        x: el.offsetLeft,
        y: el.offsetTop,
        w: el.offsetWidth,
        h: el.offsetHeight,
      }))
      .sort((a, b) => a.y - b.y);
    const placed = [];
    for (const box of boxes) {
      for (const above of placed) {
        const apart = Math.abs(box.x - above.x) >= (box.w + above.w) / 2 + 16;
        if (!apart && box.y < above.y + above.h + 48 && box.y + box.h > above.y)
          box.y = above.y + above.h + 48;
      }
      box.el.style.top = `${box.y}px`;
      placed.push(box);
      placed.sort((a, b) => a.y - b.y);
    }
  }

  const options = (from, value) =>
    Object.entries(from)
      .map(
        ([key, label]) =>
          `<option value="${esc(key)}"${key === (value ?? '') ? ' selected' : ''}>${esc(label)}</option>`,
      )
      .join('');

  function drawPanel() {
    const item = find(selected);
    const panel = $('panel');
    const held = panel.contains(document.activeElement) ? document.activeElement.id : null;
    panel.hidden = !item;
    if (!item) return;
    const isTask = Boolean(plan.tasks[selected]);
    const head = `<header><h2>${isTask ? 'Task' : 'Milestone'}</h2><button type="button" class="icon" id="close" aria-label="Close" title="Close (Esc)"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>`;
    const foot = `<footer><button type="button" class="del" id="delete">Delete ${isTask ? 'task' : 'milestone'}</button></footer>`;
    const projects = [
      ...new Set(
        milestones()
          .map((m) => m.project)
          .filter(Boolean),
      ),
    ];
    panel.innerHTML = isTask
      ? `${head}
        <label>Title<textarea id="f-title" rows="2" maxlength="${TITLE_MAX}">${esc(item.title)}</textarea></label>
        <label>Milestone<select id="f-milestoneId">${options({ '': 'No milestone', ...Object.fromEntries(milestones().map((m) => [m.id, m.name])) }, item.milestoneId)}</select></label>
        <div class="two"><label>Status<select id="f-status">${options(STATUSES, item.status)}</select></label>
        <label>Priority<select id="f-priority">${options(PRIORITIES, item.priority)}</select></label></div>
        <label>Due<input type="date" id="f-dueDate" value="${esc(item.dueDate)}"></label>
        <label>Blocked by<input id="f-blockedReason" maxlength="500" value="${esc(item.blockedReason)}" ${item.status === 'done' ? 'disabled' : ''}></label>
        <label>Notes<textarea id="f-notes" rows="5" maxlength="10000">${esc(item.notes)}</textarea></label>${foot}`
      : `${head}
        <label>Name<input id="f-name" maxlength="${NAME_MAX}" value="${esc(item.name)}"></label>
        <label>Project<input id="f-project" list="projects" value="${esc(item.project)}"></label>
        <datalist id="projects">${projects.map((p) => `<option value="${esc(p)}">`).join('')}</datalist>
        <div class="two"><label>Start<input type="date" id="f-startDate" value="${esc(item.startDate)}"></label>
        <label>End<input type="date" id="f-targetDate" value="${esc(item.targetDate)}"></label></div>
        <p class="bad" id="bad" role="alert" hidden></p>${foot}`;
    if (held) $(held)?.focus({ preventScroll: true });
  }

  function edit(field, raw) {
    const id = selected;
    const value = raw.trim();
    if (field === 'status') return setStatus(id, value);
    if ((field === 'name' || field === 'title') && !value) return drawPanel(); // a name is required: put it back
    if (field === 'startDate' || field === 'targetDate') {
      // Both as the form shows them: one refused a moment ago is still in its field.
      const dates = {
        startDate: $('f-startDate').value || null,
        targetDate: $('f-targetDate').value || null,
      };
      const wrong = dates.startDate && dates.targetDate && dates.startDate > dates.targetDate;
      $('bad').textContent = wrong
        ? 'The start is after the end. Pick an earlier start or a later end.'
        : '';
      $('bad').hidden = !wrong;
      if (!wrong) change((next) => Object.assign(next.milestones[id], dates));
      return;
    }
    const empty = field === 'notes' || field === 'project' ? '' : null;
    change((next) => {
      const target = next.milestones[id] ?? next.tasks[id];
      target[field] = value || empty;
    });
  }

  let quiet;
  function say(text, undoable = false) {
    clearTimeout(quiet);
    $('note').innerHTML =
      `<span>${esc(text)}</span>${undoable ? '<button type="button" id="note-undo">Undo</button>' : '<button type="button" id="note-close">Dismiss</button>'}`;
    $('note').hidden = false;
    if (undoable) quiet = setTimeout(hush, 8000);
  }
  function hush() {
    $('note').hidden = true;
  }

  /* ---- The view ---- */
  function look() {
    $('world').style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    const gap = 24 * view.k * (view.k < 0.5 ? 2 : 1);
    $('stage').style.backgroundSize = `${gap}px ${gap}px`;
    $('stage').style.backgroundPosition = `${view.x}px ${view.y}px`;
    $('zfit').textContent = `${Math.round(view.k * 100)}%`;
  }
  function zoomAt(px, py, k) {
    const next = Math.min(1.75, Math.max(0.15, k));
    view.x = px - ((px - view.x) * next) / view.k;
    view.y = py - ((py - view.y) * next) / view.k;
    view.k = next;
    look();
  }
  const zoomBy = (by) =>
    zoomAt($('stage').clientWidth / 2, $('stage').clientHeight / 2, view.k * by);
  function fit() {
    const boxes = [...document.querySelectorAll('.cluster')].map((el) => ({
      l: el.offsetLeft - el.offsetWidth / 2,
      r: el.offsetLeft + el.offsetWidth / 2,
      t: el.offsetTop,
      b: el.offsetTop + el.offsetHeight,
    }));
    const { clientWidth: w, clientHeight: h } = $('stage');
    if (!boxes.length) {
      Object.assign(view, { x: w / 2, y: 48, k: 1 });
      return look();
    }
    const l = Math.min(...boxes.map((b) => b.l));
    const r = Math.max(...boxes.map((b) => b.r));
    const t = Math.min(...boxes.map((b) => b.t));
    const b = Math.max(...boxes.map((box) => box.b));
    const k = Math.min(1, Math.max(0.15, Math.min((w - 48) / (r - l), (h - 112) / (b - t))));
    Object.assign(view, {
      k,
      x: w / 2 - ((l + r) / 2) * k,
      y: Math.max(32, (h - 48 - (b - t) * k) / 2) - t * k,
    });
    look();
  }
  /** Bring a card into the stage, moving no further than it has to. */
  function reveal(id) {
    const el = document.querySelector(`#world [data-act="open"][data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    if (view.k < 0.6) zoomBy(0.8 / view.k);
    const box = el.getBoundingClientRect();
    const stage = $('stage').getBoundingClientRect();
    if (box.left < stage.left + 24) view.x += stage.left + 24 - box.left;
    else if (box.right > stage.right - 24) view.x -= box.right - stage.right + 24;
    if (box.top < stage.top + 24) view.y += stage.top + 24 - box.top;
    else if (box.bottom > stage.bottom - 72) view.y -= box.bottom - stage.bottom + 72;
    look();
  }
  function focusCard(id, act = 'open') {
    document
      .querySelector(`#world [data-act="${act}"][data-id="${CSS.escape(id)}"]`)
      ?.focus({ preventScroll: true });
  }

  /* ---- Pointer. The stage holds the capture, so a card redrawn mid-press still gets its click. ---- */
  const pointers = new Map();
  let press = null;

  function act(kind, id) {
    if (kind === 'tick') setStatus(id, plan.tasks[id].status === 'done' ? 'todo' : 'done');
    else if (kind === 'open') {
      selected = id;
      draw();
      reveal(id);
    } else if (kind === 'add') {
      adding = id;
      draw();
    } else if (kind === 'unfold') {
      if (!unfolded.delete(id)) unfolded.add(id);
      draw();
    }
  }

  $('stage').addEventListener('pointerdown', (e) => {
    if (e.target.closest('#zoom, #note, #empty, input') || e.button > 1) return;
    if (e.button === 1) e.preventDefault();
    pointers.set(e.pointerId, e);
    $('stage').setPointerCapture(e.pointerId);
    if (pointers.size > 1) {
      cancelPress();
      const [a, b] = [...pointers.values()];
      press = { kind: 'pinch', gap: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
      return;
    }
    const hit = e.button === 0 ? e.target.closest('[data-act]') : null;
    const task = e.button === 0 ? e.target.closest('[data-task]')?.dataset.task : null;
    const ms =
      e.button === 0 && e.target.closest('.ms')
        ? e.target.closest('.cluster').dataset.cluster
        : null;
    press = {
      kind: task ? 'task' : ms ? 'milestone' : 'pan',
      id: task ?? ms,
      act: hit?.dataset.act,
      actId: hit?.dataset.id,
      x: e.clientX,
      y: e.clientY,
      from: ms ? { ...plan.milestones[ms] } : { ...view },
      moved: false,
    };
  });

  $('stage').addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !press) return;
    pointers.set(e.pointerId, e);
    const stage = $('stage').getBoundingClientRect();
    if (press.kind === 'pinch') {
      const [a, b] = [...pointers.values()];
      if (!b) return;
      const gap = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      zoomAt(
        (a.clientX + b.clientX) / 2 - stage.left,
        (a.clientY + b.clientY) / 2 - stage.top,
        (view.k * gap) / press.gap,
      );
      press.gap = gap;
      return;
    }
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!press.moved && Math.hypot(dx, dy) < 5) return;
    if (!press.moved) {
      press.moved = true;
      startDrag();
    }
    if (press.kind === 'pan') {
      view.x = press.from.x + dx;
      view.y = press.from.y + dy;
      look();
    } else if (press.kind === 'milestone') {
      const el = clusterOf(press.id);
      press.to = {
        x: Math.round(press.from.x + dx / view.k),
        y: Math.round(press.from.y + dy / view.k),
      };
      el.style.left = `${press.to.x}px`;
      el.style.top = `${press.to.y}px`;
    } else {
      press.ghost.style.left = `${e.clientX - press.grab.x}px`;
      press.ghost.style.top = `${e.clientY - press.grab.y}px`;
      const over =
        document.elementFromPoint(e.clientX, e.clientY)?.closest('.cluster')?.dataset.cluster ??
        null;
      if (over !== press.over) {
        document.querySelector('.cluster.target')?.classList.remove('target');
        press.over = over;
        if (over && over !== (plan.tasks[press.id].milestoneId ?? LOOSE))
          clusterOf(over).classList.add('target');
      }
    }
  });

  const clusterOf = (id) => document.querySelector(`[data-cluster="${CSS.escape(id)}"]`);

  function startDrag() {
    if (press.kind === 'pan') $('stage').classList.add('panning');
    if (press.kind === 'milestone') {
      const el = clusterOf(press.id);
      press.from = { x: el.offsetLeft, y: el.offsetTop }; // where it is drawn, not where it was stored
      el.classList.add('lifted');
    }
    if (press.kind === 'task') {
      const card = document.querySelector(`[data-task="${CSS.escape(press.id)}"]`);
      const box = card.getBoundingClientRect();
      press.grab = { x: press.x - box.left, y: press.y - box.top };
      press.ghost = card.cloneNode(true);
      press.ghost.classList.add('ghost');
      press.ghost.style.transform = `scale(${view.k})`;
      document.body.append(press.ghost);
      card.classList.add('away');
    }
  }

  function cancelPress() {
    press?.ghost?.remove();
    $('stage').classList.remove('panning');
    if (press?.moved && press.kind !== 'pan') draw();
    press = null;
  }

  function endPress(e) {
    pointers.delete(e.pointerId);
    const done = press;
    if (!done) return;
    if (done.kind === 'pinch') {
      if (!pointers.size) press = null;
      return;
    }
    if (e.type === 'pointercancel') return cancelPress();
    done.ghost?.remove();
    $('stage').classList.remove('panning');
    press = null;
    if (!done.moved) {
      if (done.act) act(done.act, done.actId);
      else if (done.kind === 'pan') close();
      return;
    }
    if (done.kind === 'milestone')
      change((next) => Object.assign(next.milestones[done.id], done.to));
    if (done.kind === 'task') {
      const to = done.over === LOOSE ? null : done.over;
      const from = plan.tasks[done.id].milestoneId;
      if (done.over && to !== from) {
        change((next) => {
          next.tasks[done.id].milestoneId = to;
        });
        say(to ? `Moved to ${plan.milestones[to].name}.` : 'Taken off its milestone.', true);
      } else draw();
    }
  }
  $('stage').addEventListener('pointerup', endPress);
  $('stage').addEventListener('pointercancel', endPress);

  $('stage').addEventListener('dblclick', (e) => {
    if (e.target !== $('stage')) return;
    const stage = $('stage').getBoundingClientRect();
    addMilestone({
      x: (e.clientX - stage.left - view.x) / view.k,
      y: (e.clientY - stage.top - view.y) / view.k,
    });
  });
  $('stage').addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        const stage = $('stage').getBoundingClientRect();
        const turn = Math.max(-60, Math.min(60, e.deltaY * unit));
        zoomAt(e.clientX - stage.left, e.clientY - stage.top, view.k * Math.exp(-turn * 0.008));
        return;
      }
      view.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
      view.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
      look();
    },
    { passive: false },
  );
  // A click with no pointer behind it: Enter, Space or a screen reader.
  $('world').addEventListener('click', (e) => {
    const hit = e.detail === 0 && e.target.closest('[data-act]');
    if (hit) act(hit.dataset.act, hit.dataset.id);
  });

  /* ---- Adding tasks ---- */
  $('world').addEventListener('keydown', (e) => {
    if (e.target.id !== 'add' || e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      addTasks(e.target.dataset.id, e.target.value);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      const { id } = e.target.dataset;
      adding = null;
      draw();
      focusCard(id);
    }
  });
  $('world').addEventListener('paste', (e) => {
    const text = e.clipboardData.getData('text/plain').replaceAll('\r', '');
    if (e.target.id !== 'add' || !text.trim().includes('\n')) return;
    e.preventDefault();
    addTasks(e.target.dataset.id, text);
  });
  $('world').addEventListener('focusout', (e) => {
    if (e.target.id !== 'add' || !e.target.isConnected || !document.hasFocus()) return;
    const { value, dataset } = e.target;
    setTimeout(() => {
      if (adding !== dataset.id || document.activeElement?.id === 'add') return;
      adding = null;
      if (value.trim())
        addTasks(dataset.id, value); // what was typed is kept, as a task
      else draw();
    });
  });

  /* ---- The panel and the bar ---- */
  function close() {
    const id = selected;
    if (!id) return;
    if ($('panel').contains(document.activeElement)) document.activeElement.blur(); // its change is written first
    selected = null;
    draw();
    focusCard(id);
  }
  $('panel').addEventListener('change', (e) => {
    if (e.target.id.startsWith('f-')) edit(e.target.id.slice(2), e.target.value);
  });
  $('panel').addEventListener('keydown', (e) => {
    if (
      e.key === 'Enter' &&
      (e.target.id === 'f-title' || e.target.id === 'f-name') &&
      !e.isComposing
    ) {
      e.preventDefault();
      const milestone = e.target.id === 'f-name' ? selected : null;
      e.target.blur();
      if (milestone) act('add', milestone);
    }
  });
  $('panel').addEventListener('click', (e) => {
    if (e.target.closest('#close')) close();
    if (e.target.closest('#delete')) remove(selected);
  });
  $('note').addEventListener('click', (e) => {
    if (e.target.id === 'note-undo') undo();
    if (e.target.id === 'note-close') hush();
  });
  $('new').addEventListener('click', () => addMilestone());
  $('first').addEventListener('click', () => addMilestone());
  $('example').addEventListener('click', () => {
    change((next) => Object.assign(next, example()));
    fit();
  });
  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('tidy').addEventListener('click', tidy);
  $('zin').addEventListener('click', () => zoomBy(1.25));
  $('zout').addEventListener('click', () => zoomBy(0.8));
  $('zfit').addEventListener('click', fit);

  /** The card an arrow key goes to: the nearest one that way, a sideways step costing more than a straight one. */
  function neighbour(from, key) {
    const a = from.getBoundingClientRect();
    const across = key === 'ArrowLeft' || key === 'ArrowRight';
    const sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
    let best = null;
    for (const el of document.querySelectorAll('#world .open')) {
      if (el === from) continue;
      const b = el.getBoundingClientRect();
      const dx = b.left + b.width / 2 - a.left - a.width / 2;
      const dy = b.top + b.height / 2 - a.top - a.height / 2;
      const ahead = (across ? dx : dy) * sign;
      if (ahead <= 2) continue;
      const cost = ahead + 2 * Math.abs(across ? dy : dx);
      if (!best || cost < best.cost) best = { el, cost };
    }
    return best?.el;
  }

  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, select');
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape') {
      if (press?.moved) return cancelPress();
      return close();
    }
    if (typing) return;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      return redo();
    }
    if (mod || e.altKey) return;
    const card = e.target.closest?.('#world [data-id]');
    if (e.key.startsWith('Arrow') && card) {
      e.preventDefault();
      const to = neighbour(
        card.classList.contains('open')
          ? card
          : (card.parentElement.querySelector('.open') ?? card),
        e.key,
      );
      if (to) {
        to.focus({ preventScroll: true });
        reveal(to.dataset.id);
      }
    } else if (e.key === 'n') {
      e.preventDefault();
      addMilestone();
    } else if (e.key === 't' && card) {
      const id = plan.milestones[card.dataset.id]
        ? card.dataset.id
        : plan.tasks[card.dataset.id]?.milestoneId;
      if (id) {
        e.preventDefault();
        act('add', id);
        reveal(id);
      }
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && card && find(card.dataset.id)) {
      e.preventDefault();
      remove(card.dataset.id);
    } else if (e.key === '+' || e.key === '=') zoomBy(1.25);
    else if (e.key === '-') zoomBy(0.8);
    else if (e.key === '0') fit();
  });

  function example() {
    const made = { milestones: {}, tasks: {} };
    const rows = [
      [
        'Launch the new website',
        'Website',
        -12,
        16,
        [
          ['Agree the page list and the copy owner', 'done', -8],
          ['Design the home and pricing pages', 'done', -4],
          ['Build the pages', 'doing', 5, 'high'],
          ['Move the blog posts over', 'todo', 9],
          [
            'Point the domain at the new host',
            'todo',
            15,
            null,
            'Waiting for access to the registrar',
          ],
        ],
      ],
      [
        'Pass the security review',
        'Security',
        0,
        40,
        [
          ['List every system that holds customer data', 'done', -1],
          ['Turn on two-factor sign-in for the team', 'review', 3],
          ['Rotate the keys older than a year', 'todo', -2, 'urgent'],
          ['Write the incident runbook', 'todo', 20],
        ],
      ],
      [
        'First ten paying customers',
        'Growth',
        null,
        75,
        [
          ['Interview five people from the waiting list', 'doing', 7],
          ['Set the price', 'todo', 21],
        ],
      ],
    ];
    let rank = 0;
    rows.forEach(([name, project, start, end, tasks], i) => {
      const id = crypto.randomUUID();
      made.milestones[id] = {
        id,
        name,
        project,
        startDate: start === null ? null : day(start),
        targetDate: day(end),
        x: i * SLOT,
        y: 0,
      };
      for (const [title, status, due, priority = null, blockedReason = null] of tasks) {
        const taskId = crypto.randomUUID();
        rank += 1;
        made.tasks[taskId] = {
          id: taskId,
          title,
          milestoneId: id,
          status,
          rank,
          notes: '',
          dueDate: day(due),
          priority,
          blockedReason,
        };
      }
    });
    return made;
  }

  $('stage').tabIndex = -1;
  look();
  $('sum').textContent = 'Loading';
  for (const id of ['new', 'tidy', 'undo', 'redo']) $(id).disabled = true;
  load()
    .then(() => {
      ready = true;
      $('new').disabled = false;
      draw();
      fit();
    })
    .catch(() => {
      $('sum').textContent = '';
      say('Your milestones could not be loaded. Reload to try again.');
    });
}
