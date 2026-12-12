// Settings window: opens beside her (see openSettingsWindow in main.js). Everything is saved at once with Save.
(async () => {
  const $ = (id) => document.getElementById(id);
  const { createEditor } = await import('./modes-editor.js');
  let settings = await window.api.getSettings();
  const applyTheme = (t) => { document.documentElement.dataset.theme = t || 'amadeus'; };
  applyTheme(settings.theme);

  // ---------------------------------------------------------------- sections
  const tabs = [...document.querySelectorAll('.tab')];
  const pages = [...document.querySelectorAll('.page')];
  function showPage(name) {
    const page = pages.find((p) => p.dataset.page === name) || pages[0];
    for (const p of pages) p.classList.toggle('on', p === page);
    for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.page === page.dataset.page));
    $('pageTitle').textContent = page.dataset.title;
    $('pageSub').textContent = page.dataset.sub;
    $('pages').scrollTop = 0;
    try { localStorage.setItem('settingsPage', page.dataset.page); } catch { /* not important */ }
    if (page.dataset.page === 'memory') fillMemory();
    if (page.dataset.page === 'tools') fillPending();
    if (page.dataset.page === 'react') window.api.reactionStatus().then((s) => { $('r-cantcheck').hidden = s.canCheck !== false; });
  }
  tabs.forEach((t) => t.addEventListener('click', () => showPage(t.dataset.page)));
  // Up and down arrows move between sections, like a list.
  document.querySelector('.nav').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = tabs.indexOf(document.activeElement);
    const next = tabs[(i + (e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus(); showPage(next.dataset.page);
  });

  // ---------------------------------------------------------------- AI service
  const PROVIDERS = {
    claude: { glyph: 'C', color: 'linear-gradient(135deg,#d9825b,#b8603e)', sub: 'Anthropic' },
    gemini: { glyph: 'G', color: 'linear-gradient(135deg,#5a8dee,#8a63d2)', sub: 'Google' },
    groq:   { glyph: 'Q', color: 'linear-gradient(135deg,#f06a3d,#c44a25)', sub: 'Fast, free tier' },
    ollama: { glyph: 'O', color: 'linear-gradient(135deg,#6b7280,#3f4553)', sub: 'On this PC' },
    aws:    { glyph: 'A', color: 'linear-gradient(135deg,#f5a623,#d4811a)', sub: 'Amazon Bedrock' },
    custom: { glyph: '+', color: 'linear-gradient(135deg,#43b39a,#2d8a76)', sub: 'OpenAI-compatible' }
  };
  const SHORT_NAMES = { claude: 'Claude', gemini: 'Gemini', groq: 'Groq', ollama: 'Ollama', aws: 'AWS Bedrock', custom: 'Custom' };
  const MODEL_HINTS = {
    claude: 'For example claude-sonnet-5-5, or claude-haiku-5-5 for a cheaper option.',
    gemini: 'Pick a model your free tier includes (check Google AI Studio). Default: gemini-3.8-flash.',
    groq: 'Enter a model name from Groq\'s model list.',
    aws: 'Use a model ID or inference profile ID, for example global.anthropic.claude-haiku-5-5 (cheap and fast) or global.anthropic.claude-sonnet-5-5.',
    ollama: 'The name of a model you have downloaded (run "ollama list" to see them).',
    custom: 'The model name your service expects.'
  };
  const KEY_HINTS = { aws: 'Create one in the AWS console: Amazon Bedrock, then API keys.' };
  let editingProvider = settings.provider;

  function buildTiles() {
    const box = $('providers');
    box.innerHTML = '';
    for (const id of Object.keys(PROVIDERS)) {
      if (!settings.providers[id]) continue;
      const meta = PROVIDERS[id];
      const p = settings.providers[id];
      const tile = document.createElement('label');
      tile.className = 'tile';
      tile.title = p.label || SHORT_NAMES[id];
      const keyNote = id === 'ollama' ? meta.sub : (p.hasKey ? 'Key saved' : meta.sub);
      tile.innerHTML = `<input type="radio" name="provider" value="${id}">` +
        `<span class="glyph" style="--g:${meta.color}">${meta.glyph}</span>` +
        `<span class="t"><b></b><small class="${p.hasKey && id !== 'ollama' ? 'has' : ''}"></small></span>`;
      tile.querySelector('b').textContent = SHORT_NAMES[id] || p.label;
      tile.querySelector('small').textContent = keyNote;
      tile.querySelector('input').addEventListener('change', () => showProvider(id));
      box.appendChild(tile);
    }
  }

  function showProvider(id) {
    editingProvider = id;
    const p = settings.providers[id];
    const radio = document.querySelector(`input[name=provider][value="${id}"]`);
    if (radio) radio.checked = true;
    $('s-key').value = '';
    $('s-keyrow').hidden = id === 'ollama';
    $('s-keyhint').textContent = (p.hasKey ? 'A key is saved. Leave blank to keep it.' : 'No key saved yet.') +
      (KEY_HINTS[id] ? ' ' + KEY_HINTS[id] : '');
    $('s-model').value = p.model;
    $('s-modelhint').textContent = MODEL_HINTS[id] || '';
    $('s-url').value = p.baseUrl;
    $('s-urlrow').hidden = !(id === 'ollama' || id === 'custom');
    $('s-regionrow').hidden = id !== 'aws';
    $('s-region').value = p.region || '';
  }

  // ---------------------------------------------------------------- personality
  // Who she is, and her modes. Edits wait for Save like everything else; only "Use this one" works at once.
  function countPrompt() {
    const n = $('s-prompt').value.length;
    $('s-promptcount').textContent = n.toLocaleString() + ' characters';
  }
  $('s-prompt').addEventListener('input', countPrompt);
  $('p-corereset').addEventListener('click', () => { $('s-prompt').value = settings.corePrompt; countPrompt(); markDirty(); });

  const MOODS = ['happy', 'smug', 'annoyed', 'flustered', 'surprised', 'thinking', 'sad', 'curious'];
  let editor = createEditor(settings.modes, settings.modeOriginals);
  editor.select(settings.active.id);
  function loadModes() {
    const shown = editor.current.id;
    editor = createEditor(settings.modes, settings.modeOriginals);
    editor.select(settings.active.id);
    editor.select(shown);             // stay on the one being looked at, if it still exists
    showModes();
  }
  function showModes() {
    const box = $('p-modes');
    box.textContent = '';
    for (const m of editor.list) {
      const tile = document.createElement('label');
      tile.className = 'tile mode';
      const radio = document.createElement('input');
      radio.type = 'radio'; radio.name = 'p-mode'; radio.value = m.id; radio.checked = m.id === editor.current.id;
      radio.addEventListener('change', () => { editor.select(m.id); showMode(); });
      const name = document.createElement('b');
      name.textContent = m.name;
      tile.append(radio, name);
      if (m.id === settings.active.id) { const used = document.createElement('small'); used.textContent = 'In use'; tile.append(used); }
      box.append(tile);
    }
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'tile new'; add.textContent = '+ New';
    add.title = 'Starts as a copy of the personality shown below';
    add.addEventListener('click', () => { editor.duplicate(); markDirty(); showModes(); $('p-name').focus(); $('p-name').select(); });
    box.append(add);
    showMode();
  }
  function showMode() {
    const m = editor.current, own = editor.isOwn(), used = m.id === settings.active.id;
    $('p-name').value = m.name;
    $('p-manner').value = m.manner;
    $('p-count').textContent = m.manner.length.toLocaleString() + ' / 2,000';
    $('p-speaks').value = m.speaksUp;
    $('p-gestures').value = m.gestures;
    showMoods();
    $('p-use').disabled = used || !editor.isSaved(m.id);
    $('p-usehint').textContent = used ? 'She acts like this now.' : editor.isSaved(m.id) ? 'Switches right away.' : 'Save first to use it.';
    $('p-reset').hidden = own;
    $('p-delete').hidden = !own;
    showModeVoice();
  }
  function showMoods() {
    for (const which of ['leans', 'rare']) {
      for (const box of $('p-' + which).querySelectorAll('input')) box.checked = editor.current[which].includes(box.value);
    }
  }
  function showModeVoice() {
    const v = editor.current.voice;
    $('p-voiceon').checked = !!v;
    $('p-voice').hidden = !v;
    if (!v) return;
    $('p-voicename').value = v.name;
    if ($('p-voicename').selectedIndex < 0) $('p-voicename').value = '';   // its files are gone: she uses the usual voice
    $('p-pitch').value = v.pitch;
    $('p-rate').value = v.rate;
    for (const id of ['p-pitch', 'p-rate']) paintSlider(id);
    showPitch();
  }
  for (const which of ['leans', 'rare']) {
    for (const mood of MOODS) {
      const label = document.createElement('label'), box = document.createElement('input'), span = document.createElement('span');
      box.type = 'checkbox'; box.value = mood;
      box.addEventListener('change', () => { editor.toggle(which, mood, box.checked); showMoods(); });
      span.textContent = mood[0].toUpperCase() + mood.slice(1);
      label.append(box, span);
      $('p-' + which).append(label);
    }
  }
  $('p-name').addEventListener('input', () => {
    editor.change({ name: $('p-name').value });
    $('p-modes').querySelector('input:checked').parentNode.querySelector('b').textContent = $('p-name').value;
  });
  $('p-manner').addEventListener('input', () => {
    editor.change({ manner: $('p-manner').value });
    $('p-count').textContent = $('p-manner').value.length.toLocaleString() + ' / 2,000';
  });
  $('p-speaks').addEventListener('change', () => editor.change({ speaksUp: $('p-speaks').value }));
  $('p-gestures').addEventListener('change', () => editor.change({ gestures: $('p-gestures').value }));
  $('p-voiceon').addEventListener('change', () => {
    editor.change({ voice: $('p-voiceon').checked ? { name: $('s-voicename').value, pitch: Number($('s-pitch').value), rate: Number($('s-rate').value) } : null });
    showModeVoice();
  });
  const changeVoice = (patch) => editor.change({ voice: { ...editor.current.voice, ...patch } });
  $('p-voicename').addEventListener('change', () => { changeVoice({ name: $('p-voicename').value }); showPitch(); });
  $('p-pitch').addEventListener('input', () => changeVoice({ pitch: Number($('p-pitch').value) }));
  $('p-rate').addEventListener('input', () => changeVoice({ rate: Number($('p-rate').value) }));
  $('p-testvoice').addEventListener('click', () => {
    const v = editor.current.voice;
    window.api.testVoice({ voiceName: v.name, voicePitch: v.pitch, voiceRate: v.rate });
  });
  $('p-reset').addEventListener('click', () => { editor.reset(); markDirty(); showModes(); });
  $('p-delete').addEventListener('click', () => {
    if (!confirm(`Delete "${editor.current.name}"? It is gone once you press Save.`)) return;
    editor.remove(); markDirty(); showModes();
  });
  $('p-use').addEventListener('click', async () => {
    const s = await window.api.useMode(editor.current.id);
    settings.active = s.active;
    showModes();
  });

  // ---------------------------------------------------------------- voice
  let sstatus = await window.api.speechStatus();   // her natural voice: what is installed
  // The usual voice as chosen, also while it is not in the list yet: Windows may list its voices late.
  let usualVoice = settings.voiceName || '';
  function showUsualVoice(name = usualVoice) {
    usualVoice = name;
    $('s-voicename').value = name;
    if ($('s-voicename').selectedIndex < 0) $('s-voicename').value = '';
    showPitch();
  }
  function fillVoices() {
    fillVoiceList($('s-voicename'));
    fillVoiceList($('p-voicename'));
    showUsualVoice();
    showModeVoice();
  }
  function fillVoiceList(sel) {
    const voices = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
    const isEn = (v) => /^en[-_]/i.test(v.lang);
    sel.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = 'Automatic (best female English voice)';
    sel.appendChild(auto);
    let list = sel;
    if (sstatus.voices.length) {               // also while switching engines: the old one still works
      const group = (label) => { const g = document.createElement('optgroup'); g.label = label; sel.appendChild(g); return g; };
      const natural = group('Natural');
      for (const v of sstatus.voices) {
        const o = document.createElement('option');
        o.value = 'kokoro:' + v.id;
        o.textContent = v.label;
        natural.appendChild(o);
      }
      list = group('Windows');
    }
    [...voices].sort((a, b) => (isEn(b) - isEn(a)) || a.name.localeCompare(b.name)).forEach((v) => {
      const o = document.createElement('option');
      o.value = v.name;
      o.textContent = v.name + ' (' + v.lang + ')';
      list.appendChild(o);
    });
  }
  function showPitch() {
    for (const p of ['s', 'p']) {          // the usual voice, and the one of the mode being edited
      const natural = $(p + '-voicename').value.startsWith('kokoro:');
      $(p + '-pitch').disabled = natural;
      $(p + '-pitchhint').hidden = !natural;
    }
  }
  $('s-voicename').addEventListener('change', () => showUsualVoice($('s-voicename').value));
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = fillVoices;

  $('s-testvoice').addEventListener('click', () => {
    window.api.testVoice({ voiceName: $('s-voicename').value, voicePitch: $('s-pitch').value, voiceRate: $('s-rate').value });
  });

  // Sliders fill up to the thumb and show their value.
  const SLIDERS = {
    's-pitch': ['o-pitch', (v) => v.toFixed(2) + 'x'],
    's-rate': ['o-rate', (v) => v.toFixed(2) + 'x'],
    'p-pitch': ['po-pitch', (v) => v.toFixed(2) + 'x'],
    'p-rate': ['po-rate', (v) => v.toFixed(2) + 'x'],
    's-scale': ['o-scale', (v) => Math.round(v * 100) + '%']
  };
  function paintSlider(id) {
    const el = $(id);
    const v = Number(el.value), lo = Number(el.min), hi = Number(el.max);
    el.style.setProperty('--fill', ((v - lo) / (hi - lo)) * 100 + '%');
    const [out, fmt] = SLIDERS[id];
    $(out).textContent = fmt(v);
  }
  for (const id of Object.keys(SLIDERS)) $(id).addEventListener('input', () => paintSlider(id));

  // ---------------------------------------------------------------- appearance
  function updateScaleHint() {
    const want = Number($('s-scale').value);
    const max = settings.maxScale || want;
    $('s-scalehint').textContent = want > max + 0.01
      ? 'Your screen only has room for ' + Math.round(max * 100) + '%, so she will be that size here.'
      : 'How big she stands on your desktop.';
  }
  $('s-scale').addEventListener('input', updateScaleHint);
  $('s-openmodels').addEventListener('click', () => window.api.openModelsFolder());

  // Her model: every .vrm, .glb or .gltf in the models folder. Each plays only the animations meant for it.
  const AVATAR_HINT = {
    vrm: 'A full character: moves, gestures, and plays the clips in "animations" plus her own folder.',
    static: 'A static model: it floats gently and plays no clips or gestures.'
  };
  let avatarKinds = {};
  function showAvatarHint() {
    $('s-avatarhint').textContent = AVATAR_HINT[avatarKinds[$('s-avatar').value]] || '';
  }
  async function fillAvatars() {
    const sel = $('s-avatar');
    let res = { avatars: [], current: '' };
    try { res = await window.api.listAvatars(); } catch { /* keep the empty list */ }
    sel.textContent = '';
    avatarKinds = {};
    for (const a of res.avatars) {
      const o = document.createElement('option');
      o.value = a.file;
      o.textContent = a.name + (a.kind === 'static' ? '  (static)' : '');
      sel.appendChild(o);
      avatarKinds[a.file] = a.kind;
    }
    if (!res.avatars.length) {
      const o = document.createElement('option');
      o.value = ''; o.textContent = 'No models yet: put one in the models folder';
      sel.appendChild(o);
    }
    sel.value = res.current;
    sel.disabled = res.avatars.length < 2;
    showAvatarHint();
  }
  $('s-avatar').addEventListener('change', showAvatarHint);
  const framing = () => (document.querySelector('input[name=framing]:checked') || {}).value || 'full';
  // Picking a theme shows it here at once; Save applies it to her too.
  const chosenTheme = () => (document.querySelector('input[name=theme]:checked') || {}).value || settings.theme;
  for (const r of document.querySelectorAll('input[name=theme]')) r.addEventListener('change', () => applyTheme(r.value));

  // ---------------------------------------------------------------- updates
  function showUpdateStatus(s) {
    settings.updateStatus = s;
    $('s-updatestatus').textContent = s && s.message ? s.message : 'No update check yet this session.';
    const ready = !!(s && s.state === 'ready');
    $('s-installupdate').hidden = !ready;
    $('updDot').hidden = !ready;
  }
  window.api.on('update:status', showUpdateStatus);

  // The token itself never comes back from the main process: only whether one is saved.
  function showTokenState() {
    $('s-token').value = '';
    $('s-tokenhint').textContent = settings.hasUpdateToken
      ? 'A token is saved. Leave blank to keep it.'
      : 'Not needed for a public repository. For a private one: a GitHub fine-grained token with read-only Contents access to it. ' +
        'Saving one while the repository above is the official one switches it to the matching -private repository.';
    $('s-cleartokenrow').hidden = !settings.hasUpdateToken;
  }
  $('s-checkupdate').addEventListener('click', async () => {
    const btn = $('s-checkupdate');
    btn.disabled = true;
    $('s-updatestatus').textContent = 'Checking for updates...';
    try {
      // Save what is typed first, so the check uses it.
      const saved = await window.api.saveSettings({ autoUpdate: $('s-autoupdate').checked, updateRepo: $('s-repo').value, updateToken: $('s-token').value });
      if (saved && saved.error) { $('s-updatestatus').textContent = saved.error; return; }
      settings = saved; showTokenState();
      $('s-repo').value = settings.updateRepo || '';
      showUpdateStatus(await window.api.checkForUpdates());
    } finally { btn.disabled = false; }
  });
  $('s-installupdate').addEventListener('click', () => window.api.installUpdate());
  $('s-cleartoken').addEventListener('click', async () => {
    const res = await window.api.saveSettings({ clearUpdateToken: true });
    if (res && !res.error) { settings = res; showTokenState(); }
  });

  const gb = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB';

  // ---------------------------------------------------------------- natural voice
  // Like voice input below: install, remove and moving the files happen at once.
  const webgpu = !!(navigator.gpu && await navigator.gpu.requestAdapter().catch(() => null));
  const chosenSpeech = () => (document.querySelector('input[name=sp-engine]:checked') || {}).value || 'cpu';
  const speechName = (e) => e === 'gpu' ? 'graphics card' : 'CPU';
  function pickSpeech(e) {
    for (const r of document.querySelectorAll('input[name=sp-engine]')) r.checked = r.value === e;
  }

  function showSpeech(s) {
    const voicesChanged = !!s.voices.length !== !!sstatus.voices.length;
    sstatus = s;
    const installing = s.state === 'installing';
    const ready = s.state === 'ready';
    $('sp-status').textContent = {
      none: 'Not installed. Sounds like a person, and her mouth follows the sounds. Runs on this PC.',
      installing: $('sp-status').dataset.step || 'Installing...',
      ready: `Ready (${speechName(s.engine)}).` + (s.message ? ` The switch did not work: ${s.message}` : '') +
        (s.engineProblem ? ` It did not work last time, so she used the Windows voice: ${s.engineProblem}` : ''),
      problem: 'Problem: ' + (s.message || 'something went wrong.')
    }[s.state] || '';
    $('sp-progress').hidden = !installing;
    $('sp-cancel').hidden = !installing;
    const switching = ready && chosenSpeech() !== s.engine;
    $('sp-install').hidden = installing || (ready && !switching);
    $('sp-install').textContent = switching ? `Switch to ${speechName(chosenSpeech())}` : (s.state === 'problem' ? 'Try again' : 'Download & install');
    $('sp-gpulabel').textContent = `Graphics card · ${gb(s.sizes.gpu)}`;
    $('sp-cpulabel').textContent = `CPU · ${gb(s.sizes.cpu)}`;
    $('sp-enginehint').textContent = webgpu
      ? 'The graphics card starts speaking sooner. The CPU takes a second or two longer.'
      : 'No suitable graphics card found, so the CPU is used.';
    for (const r of document.querySelectorAll('input[name=sp-engine]')) r.disabled = installing || (r.value === 'gpu' && !webgpu);
    $('sp-dir').value = s.dir || '';
    $('sp-dir').title = s.dir || '';
    $('sp-choosedir').disabled = installing;
    $('sp-removecard').hidden = installing || s.state === 'none';
    $('sp-removehint').textContent = ready ? `Frees ${gb(s.sizes[s.engine] || 0)}. She goes back to the Windows voice.` : 'Deletes the downloaded files.';
    if (voicesChanged) fillVoices();
  }
  window.api.on('speech:status', showSpeech);
  window.api.on('speech:progress', (p) => {
    $('sp-progress').querySelector('i').style.width = Math.round(p.overall * 100) + '%';
    $('sp-status').dataset.step = `${p.step}… ${Math.round(p.overall * 100)}%`;
    if (sstatus.state === 'installing') $('sp-status').textContent = $('sp-status').dataset.step;
  });
  for (const r of document.querySelectorAll('input[name=sp-engine]')) r.addEventListener('change', () => showSpeech(sstatus));

  // After an install or removal the main process has picked another voice: show it, keeping other unsaved edits.
  async function speechDone(res) {
    showSpeech(await window.api.speechStatus());
    if (res && res.error) { $('sp-status').textContent = res.error === 'cancelled' ? 'Cancelled. Nothing was installed.' : res.error; return; }
    settings = await window.api.getSettings();
    showUsualVoice(settings.voiceName || '');
  }
  $('sp-install').addEventListener('click', async () => {
    $('sp-status').dataset.step = 'Starting…';
    showSpeech({ ...sstatus, state: 'installing' });
    speechDone(await window.api.speechInstall(chosenSpeech()));
  });
  $('sp-cancel').addEventListener('click', () => window.api.speechCancel());
  $('sp-remove').addEventListener('click', async () => {
    const size = sstatus.state === 'ready' ? ` (${gb(sstatus.sizes[sstatus.engine] || 0)})` : '';
    if (!confirm(`Remove her natural voice${size}? She goes back to the Windows voice; you can install it again any time.`)) return;
    speechDone(await window.api.speechRemove());
  });
  $('sp-choosedir').addEventListener('click', async () => {
    const res = await window.api.speechChooseDir();
    showSpeech(await window.api.speechStatus());
    if (res && res.error) $('sp-status').textContent = res.error;
  });

  // ---------------------------------------------------------------- voice input
  // Install, remove and moving the files happen at once; the switches and microphone are saved with Save.
  let vstatus = await window.api.voiceStatus();
  let lastTried = null;   // engine of the last install attempt, to offer the CPU one if the GPU one failed
  const chosenEngine = () => (document.querySelector('input[name=vi-engine]:checked') || {}).value || 'cpu';
  const engineName = (e) => e === 'gpu' ? 'NVIDIA GPU' : 'CPU';

  function showVoice(s) {
    vstatus = s;
    const installing = s.state === 'installing';
    const ready = s.state === 'ready';
    $('vi-status').textContent = {
      none: 'Not installed. Everything runs on this PC: nothing you say leaves it.',
      installing: $('vi-status').dataset.step || 'Installing...',
      ready: `Ready (${engineName(s.engine)}).` + (s.message ? ` The switch did not work: ${s.message}` : ''),
      problem: 'Problem: ' + (s.message || 'something went wrong.')
    }[s.state] || '';
    $('vi-progress').hidden = !installing;
    $('vi-cancel').hidden = !installing;
    $('vi-usecpu').hidden = !(s.state === 'problem' && lastTried === 'gpu');
    const switching = ready && chosenEngine() !== s.engine;
    $('vi-install').hidden = installing || (ready && !switching);
    $('vi-install').textContent = switching ? `Switch to ${engineName(chosenEngine())}` : (s.state === 'problem' ? 'Try again' : 'Download & install');
    const gpu = document.querySelector('input[name=vi-engine][value=gpu]');
    gpu.disabled = !s.gpuAvailable;
    $('vi-gpulabel').textContent = `NVIDIA GPU · ${gb(s.sizes.gpu)}`;
    $('vi-cpulabel').textContent = `CPU · ${gb(s.sizes.cpu)}`;
    $('vi-enginehint').textContent = s.gpuAvailable
      ? 'The GPU engine answers in well under a second. The CPU one takes a second or two and suits PCs without an NVIDIA card.'
      : 'No NVIDIA graphics card found, so the CPU engine is used.';
    for (const r of document.querySelectorAll('input[name=vi-engine]')) r.disabled = installing || (r.value === 'gpu' && !s.gpuAvailable);
    $('vi-dir').value = s.dir || '';
    $('vi-dir').title = s.dir || '';
    $('vi-choosedir').disabled = installing;
    for (const id of ['vi-on', 'vi-wake', 'vi-mic']) $(id).disabled = !ready;
    $('vi-removecard').hidden = installing || s.state === 'none';
    $('vi-removehint').textContent = ready ? `Frees ${gb(s.sizes[s.engine] || 0)}. You can install them again any time.` : 'Deletes the downloaded files.';
    if (ready) fillMics();
  }
  function pickEngine(e) {
    for (const r of document.querySelectorAll('input[name=vi-engine]')) r.checked = r.value === e;
  }

  // Microphone names are only visible once the page has been allowed to use one, so ask once (briefly).
  let micsFilled = false;
  async function fillMics() {
    if (micsFilled) return;
    micsFilled = true;
    let devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    if (devices.length && !devices[0].label) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
        devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      } catch { /* no access: the list shows generic names */ }
    }
    const sel = $('vi-mic');
    sel.textContent = '';
    const add = (value, text) => { const o = document.createElement('option'); o.value = value; o.textContent = text; sel.appendChild(o); };
    add('', 'Windows default');
    devices.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
      .forEach((d, i) => add(d.deviceId, d.label || `Microphone ${i + 1}`));
    sel.value = [...sel.options].some((o) => o.value === settings.micDeviceId) ? settings.micDeviceId : '';
  }

  window.api.on('voice:status', showVoice);
  window.api.on('voice:progress', (p) => {
    $('vi-progress').querySelector('i').style.width = Math.round(p.overall * 100) + '%';
    $('vi-status').dataset.step = `${p.step}… ${Math.round(p.overall * 100)}%`;
    if (vstatus.state === 'installing') $('vi-status').textContent = $('vi-status').dataset.step;
  });
  for (const r of document.querySelectorAll('input[name=vi-engine]')) r.addEventListener('change', () => showVoice(vstatus));

  async function installVoice(engine) {
    lastTried = engine;
    $('vi-status').dataset.step = 'Starting…';
    showVoice({ ...vstatus, state: 'installing' });
    const res = await window.api.voiceInstall(engine);
    showVoice(await window.api.voiceStatus());
    if (res && res.error === 'cancelled') $('vi-status').textContent = 'Cancelled. Nothing was installed.';
  }
  $('vi-install').addEventListener('click', () => installVoice(chosenEngine()));
  $('vi-usecpu').addEventListener('click', () => { pickEngine('cpu'); installVoice('cpu'); });
  $('vi-cancel').addEventListener('click', () => window.api.voiceCancel());
  $('vi-remove').addEventListener('click', async () => {
    const size = vstatus.state === 'ready' ? ` (${gb(vstatus.sizes[vstatus.engine] || 0)})` : '';
    if (!confirm(`Remove her voice files${size}? Voice input turns off; you can install it again any time.`)) return;
    const res = await window.api.voiceRemove();
    showVoice(await window.api.voiceStatus());
    if (res && res.error) $('vi-status').textContent = res.error;
  });
  $('vi-choosedir').addEventListener('click', async () => {
    const res = await window.api.voiceChooseDir();
    showVoice(await window.api.voiceStatus());
    if (res && res.error) $('vi-status').textContent = res.error;
  });

  // ---------------------------------------------------------------- fill, save, close
  function fill() {
    buildTiles();
    showProvider(settings.provider);
    $('s-prompt').value = settings.systemPrompt;
    countPrompt();
    loadModes();
    $('s-voice').checked = !!settings.voiceEnabled;
    fillVoices();
    showUsualVoice(settings.voiceName || '');
    if (!document.querySelector('input[name=sp-engine]:checked')) pickSpeech(sstatus.state === 'ready' ? sstatus.engine : (webgpu ? 'gpu' : 'cpu'));
    showSpeech(sstatus);
    $('s-pitch').value = settings.voicePitch || 1.1;
    $('s-rate').value = settings.voiceRate || 1.05;
    $('vi-on').checked = !!settings.voiceInput;
    $('vi-wake').checked = settings.wakeWords !== false;
    if ([...$('vi-mic').options].some((o) => o.value === settings.micDeviceId)) $('vi-mic').value = settings.micDeviceId;
    if (!document.querySelector('input[name=vi-engine]:checked')) {
      pickEngine(vstatus.state === 'ready' ? vstatus.engine : (vstatus.gpuAvailable ? 'gpu' : 'cpu'));
    }
    showVoice(vstatus);
    $('s-top').checked = !!settings.alwaysOnTop;
    $('s-idle').checked = settings.idleGestures !== false;
    $('s-moods').checked = settings.moods !== false;
    $('s-memauto').checked = settings.memoryAuto !== false;
    $('s-memkeep').checked = settings.memoryKeepSessions !== false;
    $('s-through').checked = settings.clickThrough !== false;
    fillTools();
    fillReactions();
    $('s-scale').value = settings.modelScale || 1;
    for (const r of document.querySelectorAll('input[name=framing]')) r.checked = r.value === settings.framing;
    for (const r of document.querySelectorAll('input[name=theme]')) r.checked = r.value === settings.theme;
    applyTheme(settings.theme);
    $('s-rot').value = settings.modelRotation;
    fillAvatars();
    $('s-autoupdate').checked = settings.autoUpdate !== false;
    $('s-repo').value = settings.updateRepo || '';
    showTokenState();
    const v = 'Version ' + (settings.appVersion || '?');
    $('s-version').textContent = v;
    $('s-versionshort').textContent = v;
    $('s-updatemode').textContent = settings.updateMode === 'auto'
      ? 'Updates download and install for you.'
      : 'Updates open the download page for you.';
    showUpdateStatus(settings.updateStatus);
    for (const id of Object.keys(SLIDERS)) paintSlider(id);
    updateScaleHint();
    setStatus('');
  }

  const status = $('s-status');
  let dirty = false;
  let closeArmed = false;
  function setStatus(text, kind) {
    status.textContent = text;
    status.className = kind || '';
  }
  function markDirty() {
    dirty = true;
    closeArmed = false;
    setStatus('Unsaved changes', 'dirty');
  }
  // Typing in the token box during an update check is not a change to the rest, but it is still unsaved.
  // Facts and past conversations (.mem-live) are saved as they change, so they are not unsaved settings.
  const isSetting = (t) => t.matches('input, textarea, select') && t.name !== 'vi-engine' && t.name !== 'sp-engine' && t.name !== 'p-mode' && !t.closest('.mem-live');
  $('pages').addEventListener('input', (e) => { if (isSetting(e.target)) markDirty(); });
  $('pages').addEventListener('change', (e) => { if (isSetting(e.target)) markDirty(); });   // the engines are choices for Install, not settings

  // ---------------------------------------------------------------- memory
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const iconBtn = (title) => { const b = el('button', 'iconbtn mem-del'); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.innerHTML = '<svg><use href="#i-close"/></svg>'; return b; };

  async function fillMemory() {
    const m = await window.api.memoryList();
    const facts = $('m-facts');
    facts.textContent = '';
    for (const f of m.facts) {
      const li = el('li', 'mem-fact');
      const input = el('input');
      input.type = 'text'; input.maxLength = 300; input.value = f.text; input.title = 'Saved ' + when(f.updated);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
      input.addEventListener('change', async () => {
        const res = await window.api.memorySaveFact({ id: f.id, text: input.value });
        if (res && res.error) input.value = f.text; else f.text = input.value.trim();
      });
      const del = iconBtn('Forget this');
      del.addEventListener('click', async () => { await window.api.memoryDeleteFact(f.id); fillMemory(); });
      li.append(input, del);
      facts.append(li);
    }
    $('m-factcount').textContent = m.facts.length
      ? m.facts.length + ' saved' + (m.skipped ? ' · ' + m.skipped + ' not being sent (over the limit)' : '')
      : 'Nothing yet';

    const list = $('m-sessions');
    list.textContent = '';
    for (const s of m.sessions) {
      const li = el('li', 'mem-session');
      const open = el('button', 'mem-open');
      open.type = 'button';
      open.append(el('b', '', when(s.started)), el('small', '', s.count + ' messages · ' + (s.first || '')));
      open.addEventListener('click', () => showSession(s.file));
      const del = iconBtn('Delete this conversation');
      del.addEventListener('click', async () => { await window.api.memoryDeleteSession(s.file); $('m-view').hidden = true; fillMemory(); });
      li.append(open, del);
      list.append(li);
    }
    $('m-sesscount').textContent = m.sessions.length ? m.sessions.length + ' kept' : 'None yet';
  }

  async function showSession(file) {
    const s = await window.api.memorySession(file);
    const view = $('m-view');
    view.textContent = '';
    if (!s) { view.hidden = true; return; }
    const head = el('div', 'mem-head');
    head.append(el('b', '', when(s.started)));
    const x = iconBtn('Close');
    x.addEventListener('click', () => { view.hidden = true; });
    head.append(x);
    view.append(head);
    for (const msg of s.messages) view.append(el('p', 'mem-line ' + (msg.role === 'user' ? 'you' : 'her'), msg.text));
    view.hidden = false;
    view.scrollIntoView({ block: 'nearest' });
  }

  $('m-addform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await window.api.memorySaveFact({ text: $('m-add').value });
    if (res && !res.error) { $('m-add').value = ''; fillMemory(); }
  });
  $('m-open').addEventListener('click', () => window.api.memoryOpen());
  $('m-clear').addEventListener('click', async () => { if (await window.api.memoryClear()) { $('m-view').hidden = true; fillMemory(); } });

  // ---------------------------------------------------------------- tools
  const TOOL_ROWS = [
    ['timers', 'Timers and reminders', 'She sets them when you ask; they go off even after a restart.'],
    ['weather', 'Weather', 'Now and the next days, for your city or one you name.'],
    ['openSite', 'Open websites', 'In your browser. Web addresses only.'],
    ['openApp', 'Open apps', 'Only apps in your Start menu, by name.'],
    ['openFile', 'Open files and folders', 'Files that exist; never programs or scripts.'],
    ['clipboardRead', 'Read the clipboard', 'The text is sent to your AI service.'],
    ['clipboardSet', 'Set the clipboard', 'She copies text for you.'],
    ['screen', 'Look at the screen', 'A screenshot of the monitor your mouse is on, sent to your AI service.']
  ];
  function buildModes() {
    const box = $('t-modes');
    if (box.childElementCount) return;
    for (const [id, name, hint] of TOOL_ROWS) {
      const row = el('div', 'switchrow toolrow');
      const text = el('span');
      text.append(el('b', null, name), el('small', null, hint));
      const seg = el('div', 'seg');
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', name);
      for (const [v, label] of [['always', 'Always'], ['ask', 'Ask'], ['never', 'Never']]) {
        const l = el('label');
        const r = el('input');
        r.type = 'radio'; r.name = 'tool-' + id; r.value = v;
        l.append(r, el('span', null, label));
        seg.append(l);
      }
      row.append(text, seg);
      box.append(row);
    }
  }
  function fillTools() {
    buildModes();
    const modes = settings.toolModes || {};
    for (const [id] of TOOL_ROWS) {
      for (const r of document.querySelectorAll(`input[name=tool-${id}]`)) r.checked = r.value === modes[id];
    }
    $('t-city').value = settings.weatherCity || '';
    $('t-unit').value = settings.weatherUnit || 'auto';
  }
  const chosenModes = () => Object.fromEntries(TOOL_ROWS.map(([id]) => {
    const r = document.querySelector(`input[name=tool-${id}]:checked`);
    return [id, r ? r.value : (settings.toolModes || {})[id]];
  }));
  const dueText = (ms) => new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function showPending(pending) {
    const list = $('t-pending');
    list.textContent = '';
    for (const p of pending) {
      const li = el('li', 'mem-fact tool-pending');
      const what = el('span', 'mem-open');
      what.append(el('b', null, (p.kind === 'timer' ? 'Timer' : 'Reminder') + (p.label ? ': ' + p.label : '')), el('small', null, dueText(p.due) + '  ·  ' + p.id));
      const del = iconBtn('Cancel this ' + (p.kind === 'timer' ? 'timer' : 'reminder'));
      del.addEventListener('click', async () => { await window.api.toolsCancel(p.id); fillPending(); });
      li.append(what, del);
      list.append(li);
    }
    $('t-none').hidden = pending.length > 0;
    $('t-count').textContent = pending.length ? pending.length + ' pending' : '';
  }
  async function fillPending() { showPending((await window.api.toolsList()).pending); }
  window.api.on('tools:changed', (t) => showPending(t.pending));

  // ---------------------------------------------------------------- acting on her own
  const LEVEL_HINT = {
    off: 'She only talks when you talk to her, and ignores clicks and drags.',
    quiet: 'At most 3 lines a day, at least 2 hours apart: when you come back, and when you have worked for long.',
    normal: 'At most 8 lines a day, at least 45 minutes apart: also the time of day, and a thought now and then.',
    chatty: 'At most 20 lines a day, at least 15 minutes apart.'
  };
  const chosenLevel = () => (document.querySelector('input[name=r-level]:checked') || {}).value || settings.reactionLevel;
  function showReactionHints() {
    $('r-levelhint').textContent = LEVEL_HINT[chosenLevel()] || '';
    const source = $('r-source').value;
    const id = source === 'chat' ? settings.provider : 'gemini';
    const p = settings.providers[id] || {};
    $('r-sourcehint').textContent = source === 'builtin' ? 'Free, and works offline.'
      : id !== 'ollama' && !p.hasKey ? `No API key for ${p.label} yet, so she uses built-in lines. Add one under AI service.`
      : id === 'gemini' ? 'Uses your Gemini key and model. Free if its Google project has no billing; the limit is shared with Gemini chats, and Google may use what is sent to improve its products.'
      : id === 'ollama' ? `Uses ${p.label}. Free, and nothing leaves this PC.`
      : `Uses ${p.label}. A few short requests a day, at that service's price.`;
    $('r-facts').disabled = source === 'builtin';
  }
  function fillReactions() {
    for (const r of document.querySelectorAll('input[name=r-level]')) r.checked = r.value === settings.reactionLevel;
    $('r-source').value = settings.reactionSource;
    $('r-facts').checked = settings.reactionFacts !== false;
    $('r-lines').value = settings.reactionLines || '';
    showReactionHints();
  }
  for (const r of document.querySelectorAll('input[name=r-level]')) r.addEventListener('change', showReactionHints);
  $('r-source').addEventListener('change', showReactionHints);
  $('r-try').addEventListener('click', async () => {
    const btn = $('r-try'), note = $('r-trynote');
    btn.disabled = true;
    note.textContent = 'Thinking...';
    try {
      const res = await window.api.reactionSayNow();
      note.textContent = (res.from === 'ai' ? 'That one came from the AI.'
        : res.from === 'builtin' ? 'That was a built-in line.' + (res.note ? ' The AI did not answer: ' + res.note : '')
        : res.note) + (dirty ? ' Save first to try your changes.' : '');
    } catch { note.textContent = 'That did not work. Try again in a moment.'; } finally { btn.disabled = false; }
  });

  async function save() {
    const btn = $('s-save');
    btn.disabled = true;
    try {
      const res = await window.api.saveSettings({
        provider: editingProvider,
        providerConfig: {
          id: editingProvider,
          apiKey: $('s-key').value,
          model: $('s-model').value,
          baseUrl: $('s-url').value,
          region: $('s-region').value
        },
        systemPrompt: $('s-prompt').value,
        modes: editor.list,          // not the one in use: that is switched by itself, so Save cannot undo it
        voiceEnabled: $('s-voice').checked,
        voiceName: usualVoice,
        voicePitch: Number($('s-pitch').value) || 1.1,
        voiceRate: Number($('s-rate').value) || 1.05,
        voiceInput: $('vi-on').checked && vstatus.state === 'ready',
        wakeWords: $('vi-wake').checked,
        micDeviceId: $('vi-mic').value,
        alwaysOnTop: $('s-top').checked,
        idleGestures: $('s-idle').checked,
        moods: $('s-moods').checked,
        memoryAuto: $('s-memauto').checked,
        memoryKeepSessions: $('s-memkeep').checked,
        toolModes: chosenModes(),
        weatherCity: $('t-city').value,
        weatherUnit: $('t-unit').value,
        reactionLevel: chosenLevel(),
        reactionSource: $('r-source').value,
        reactionFacts: $('r-facts').checked,
        reactionLines: $('r-lines').value,
        clickThrough: $('s-through').checked,
        autoUpdate: $('s-autoupdate').checked,
        updateRepo: $('s-repo').value,
        updateToken: $('s-token').value,
        modelScale: Number($('s-scale').value) || 1,
        framing: framing(),
        theme: chosenTheme(),
        modelRotation: Number($('s-rot').value) || 0,
        ...($('s-avatar').value ? { avatar: $('s-avatar').value } : {})
      });
      if (res.error) { setStatus(res.error, 'err'); return false; }
      settings = res;
      loadModes();
      buildTiles();
      showProvider(editingProvider);
      showTokenState();
      $('t-city').value = settings.weatherCity || '';
      showReactionHints();
      $('s-repo').value = settings.updateRepo || '';
      updateScaleHint();
      dirty = false;
      setStatus('Saved', 'ok');
      return true;
    } finally { btn.disabled = false; }
  }

  // Closing with unsaved changes asks once: a second close discards them.
  function close() {
    if (dirty && !closeArmed) {
      closeArmed = true;
      setStatus('Unsaved changes. Close again to discard them, or Save.', 'dirty');
      return;
    }
    window.api.closeSettings();
  }

  $('s-save').addEventListener('click', save);
  $('s-close').addEventListener('click', close);
  $('x').addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  });

  // Changed elsewhere (her right-click menu, her size on another monitor): refresh what is not being edited.
  window.api.on('settings:changed', (s) => {
    settings = s;
    if (dirty) { updateScaleHint(); showModes(); return; }
    fill();
  });

  // 'persona': from her menu. 'token': her updater asks for a new token there.
  function focusOn(what) {
    if (what === 'persona') showPage('persona');
    if (what === 'token') {
      showPage('updates');
      const box = $('s-token');
      box.focus();
      $('s-tokenhint').textContent = 'Paste a new token here, then press Check now.';
    }
  }
  window.api.on('settings:focus', (opts) => focusOn(opts && opts.focus));   // the window was already open

  fill();
  let start = 'ai';
  try { start = localStorage.getItem('settingsPage') || 'ai'; } catch { /* first time */ }
  showPage(start);
  focusOn(location.hash.slice(1));
})();
