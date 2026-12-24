// Plays the recorded runs, and on request repeats them with the same engine in the browser.

const $ = (selector) => document.querySelector(selector);
const root = document.documentElement;

const demo = $('[data-demo]');
const manifest = JSON.parse($('#manifest').textContent);
const built = {}; // id -> parsed recorded run
const state = { id: manifest.scenarios[0], align: false, at: 0, pane: 'agent' };

/** The browser tests read what the live engine produced from here. */
window.alignDemo = { live: {} };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const lines = (text) => text.split('\n').slice(0, -1);

/** A file listing. `mark(number, text)` returns a label for a line that needs one, else ''. */
function listing(list, text, mark) {
  list.replaceChildren(
    ...lines(text).map((line, i) => {
      const item = el('li');
      const label = mark(i + 1, line);
      const sign = el('span', 'sign', label ? label[0] : ' ');
      sign.setAttribute('aria-hidden', 'true');
      item.append(el('span', 'no', String(i + 1)), sign, el('code', '', line || ' '));
      if (label) {
        item.className = label.slice(1);
        item.append(el('span', 'visually-hidden', label[0] === '+' ? ' (written in this step)' : ' (not what the real file says)'));
      }
      return item;
    }),
  );
}

function entry(step) {
  const block = el('div', 'entry');
  block.append(el('p', 'say', step.say));
  if (step.cmd) block.append(el('pre', 'cmd', `$ ${step.cmd}`));
  if (step.out) block.append(el('pre', 'out', step.out.replace(/\n+$/, '')));
  for (const [kind, title, text] of [
    ['refusal', 'ALIGN refused this command. It did not run.', step.refusal],
    ['notice', 'ALIGN added this to the output:', step.notice],
  ]) {
    if (!text) continue;
    const box = el('div', `align ${kind}`);
    box.append(el('p', 'align-title', title), el('pre', '', text));
    block.append(box);
  }
  return block;
}

function render() {
  const run = built[state.id];
  if (!run) return;
  const mode = run[state.align ? 'on' : 'off'];
  const steps = mode.steps;
  state.at = Math.min(Math.max(state.at, 0), steps.length);
  const step = steps[state.at - 1];
  const file = step ? step.file : run.start;
  const held = step ? step.holds : '';

  $('[data-task]').textContent = run.task;
  for (const name of document.querySelectorAll('[data-path]')) name.textContent = run.path;
  $('[data-position]').textContent = state.at ? `Step ${state.at} of ${steps.length}` : `Start, ${steps.length} steps`;
  $('[data-back]').setAttribute('aria-disabled', String(state.at === 0));
  $('[data-next]').setAttribute('aria-disabled', String(state.at === steps.length));
  const toggle = $('[data-align]');
  toggle.setAttribute('aria-checked', String(state.align));
  toggle.querySelector('[data-align-state]').textContent = state.align ? 'on' : 'off';

  const terminal = $('[data-terminal]');
  terminal.replaceChildren(
    ...(state.at ? steps.slice(0, state.at).map(entry) : [el('p', 'mute', 'Nothing has run yet. Press Next.')]),
  );
  // Show the newest entry from its first line.
  const last = terminal.lastElementChild;
  terminal.scrollTop = last.offsetTop; // the terminal is the entry's offset parent

  const real = lines(file);
  const beliefList = $('[data-held]');
  listing(beliefList, held, (n, text) => (real[n - 1] === text ? '' : '≠differs'));
  $('[data-held-note]').textContent = held
    ? [...steps.slice(0, state.at)].reverse().find((s) => s.note)?.note ?? ''
    : 'It has not read the file yet.';
  const changed = new Set(step?.changed ?? []);
  listing($('[data-file]'), file, (n) => (changed.has(n) ? '+changed' : ''));
  $('[data-changed]').hidden = !changed.size;

  const verdict = $('[data-verdict]');
  verdict.hidden = state.at !== steps.length;
  if (!verdict.hidden) {
    const right = mode.verdict.every((v) => v.ok);
    verdict.className = right ? 'verdict right' : 'verdict wrong';
    verdict.replaceChildren(
      el('strong', '', right ? 'The file is right.' : 'The file is wrong.'),
      ...mode.verdict.map((v) =>
        el('span', '', `${v.expr} ${v.got === 'gone' ? 'is gone' : `is ${v.got}`}${v.ok ? '.' : `, and should be ${v.want}.`}`),
      ),
    );
  } else verdict.replaceChildren();

  $('[data-source]').textContent = window.alignDemo.live[state.id]
    ? 'Showing what the engine in your browser just produced.'
    : 'Showing the run recorded when this page was built.';
  const status = step ? `${step.say}${step.refusal ? ' ALIGN refused the command.' : step.notice ? ' ALIGN added a notice.' : ''}` : run.task;
  const end = verdict.hidden ? '' : ` ${verdict.querySelector('strong').textContent}`;
  $('[data-announce]').textContent = `${$('[data-position]').textContent}. ${status}${end}`;
}

function go(change) {
  Object.assign(state, change);
  render();
}

function showPane(pane) {
  state.pane = pane;
  for (const tab of document.querySelectorAll('[role="tab"]')) {
    const on = tab.dataset.tab === pane;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  }
  demo.dataset.pane = pane;
}

$('[data-back]').addEventListener('click', () => go({ at: state.at - 1 }));
$('[data-next]').addEventListener('click', () => go({ at: state.at + 1 }));
$('[data-align]').addEventListener('click', () => go({ align: !state.align }));
for (const radio of document.querySelectorAll('input[name="scenario"]')) {
  radio.addEventListener('change', async () => {
    state.id = radio.value;
    state.at = 0;
    if (engine) repeat(radio.value);
    render();
  });
}
for (const tab of document.querySelectorAll('[role="tab"]')) {
  tab.addEventListener('click', () => showPane(tab.dataset.tab));
  tab.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    showPane(state.pane === 'agent' ? 'file' : 'agent');
    $(`[data-tab="${state.pane}"]`).focus();
  });
}
demo.addEventListener('keydown', (event) => {
  if (event.target.matches('input, [role="tab"]') || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowRight') go({ at: state.at + 1 });
  else if (event.key === 'ArrowLeft') go({ at: state.at - 1 });
  else return;
  event.preventDefault();
});

// ---------------------------------------------------------------- theme

$('[data-theme-button]').addEventListener('click', () => {
  const theme = root.dataset.theme;
  const dark = theme ? theme !== 'light' : matchMedia('(prefers-color-scheme: dark)').matches;
  const next = theme === 'neon' ? null : dark ? 'light' : 'dark';
  if (next) root.dataset.theme = next;
  else delete root.dataset.theme;
  try {
    if (next) localStorage.setItem('va:theme', next);
    else localStorage.removeItem('va:theme');
  } catch {
    // Storage is blocked: the choice lasts as long as the page.
  }
});

// ---------------------------------------------------------------- live

let engine; // the loaded Python, once "Run it live" has finished

async function download(file, progress) {
  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`${file.url}: ${response.status}`);
  const chunks = [];
  for (const reader = response.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    progress(value.length);
  }
  let body = new Blob(chunks);
  // Files ending .gz are unpacked here, unless the server already did it.
  const head = new Uint8Array(await body.slice(0, 2).arrayBuffer());
  if (file.url.endsWith('.gz') && head[0] === 0x1f && head[1] === 0x8b) {
    body = await new Response(body.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  }
  return body.arrayBuffer();
}

async function loadEngine(report) {
  const total = manifest.live.filter((file) => !file.module).reduce((sum, file) => sum + file.bytes, 0);
  let got = 0;
  // A server may compress a file on the way, and the browser then counts more bytes than it got.
  const progress = (n) => report(Math.min((got += n) / total, 0.99), 'Downloading');
  report(0, 'Downloading');
  const files = new Map();
  await Promise.all(
    manifest.live
      .filter((file) => !file.module)
      .map(async (file) => files.set(new URL(file.serves ?? file.url, location.href).href, await download(file, progress))),
  );
  const { loadPyodide } = await import(new URL('pyodide/pyodide.mjs', location.href).href);
  // Hand Pyodide the bytes already fetched, so nothing is downloaded twice.
  const realFetch = window.fetch;
  window.fetch = (input, init) => {
    const url = new URL(input.url ?? input, location.href).href;
    const bytes = files.get(url);
    if (!bytes) return realFetch(input, init);
    const type = url.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    return Promise.resolve(new Response(bytes, { headers: { 'Content-Type': type } }));
  };
  try {
    report(0.99, 'Starting Python');
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    const py = await loadPyodide({ indexURL: new URL('pyodide/', location.href).href });
    py.unpackArchive(files.get(new URL('engine.zip', location.href).href), 'zip', { extractDir: '/demo' });
    py.runPython('import sys; sys.path.insert(0, "/demo"); import demo');
    return py;
  } finally {
    window.fetch = realFetch;
  }
}

/** Runs one scenario in the browser's engine and says whether it matches the recording. */
function repeat(id) {
  const text = engine.globals.get('demo').scenario_json(id);
  window.alignDemo.live[id] = text;
  const same = text === built[id].text;
  built[id] = { ...JSON.parse(text), text: built[id].text };
  const status = $('[data-live-status]');
  status.textContent = same
    ? 'Ran live in your browser. It matches the recorded run.'
    : 'Ran live in your browser. It differs from the recorded run; what you see is the live one.';
  status.dataset.result = same ? 'match' : 'differ';
}

$('[data-live]').addEventListener('click', async () => {
  const button = $('[data-live]');
  if (button.getAttribute('aria-disabled') === 'true') return;
  button.setAttribute('aria-disabled', 'true');
  const bar = $('[data-progress]');
  const status = $('[data-live-status]');
  bar.hidden = false;
  delete status.dataset.result;
  let said = '';
  try {
    engine ??= await loadEngine((share, what) => {
      bar.value = share;
      const next = what === 'Downloading' ? `Downloading, ${Math.floor(share * 10) * 10}%` : `${what}…`;
      if (next !== said) status.textContent = said = next;
    });
    bar.value = 1;
    repeat(state.id);
    state.at = 0;
    render();
    bar.hidden = true;
  } catch (error) {
    console.error(error);
    bar.hidden = true;
    status.textContent = 'The live engine did not load in this browser. The recorded run above still works.';
    status.dataset.result = 'error';
    button.setAttribute('aria-disabled', 'false');
  }
});

// ---------------------------------------------------------------- start

Promise.all(
  manifest.scenarios.map(async (id) => {
    const response = await fetch(`data/${id}.json`);
    if (!response.ok) throw new Error(`data/${id}.json: ${response.status}`);
    const text = await response.text();
    built[id] = { ...JSON.parse(text), text };
  }),
).then(
  () => {
    demo.hidden = false;
    $('[data-transcript]').open = false;
    document.querySelector(`input[value="${state.id}"]`).checked = true;
    showPane('agent');
    render();
  },
  (error) => {
    console.error(error);
    $('[data-load-error]').hidden = false; // the text version below stays open
  },
);
