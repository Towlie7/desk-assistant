// Settings window: opens beside her (see openSettingsWindow in main.js). Everything is saved at once with Save.
(async () => {
  const $ = (id) => document.getElementById(id);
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
  function countPrompt() {
    const n = $('s-prompt').value.length;
    $('s-promptcount').textContent = n.toLocaleString() + ' characters';
  }
  $('s-prompt').addEventListener('input', countPrompt);

  // ---------------------------------------------------------------- voice
  function fillVoices() {
    const sel = $('s-voicename');
    const voices = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
    const isEn = (v) => /^en[-_]/i.test(v.lang);
    const keep = sel.options.length ? sel.value : (settings.voiceName || '');
    sel.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = 'Automatic (best female English voice)';
    sel.appendChild(auto);
    [...voices].sort((a, b) => (isEn(b) - isEn(a)) || a.name.localeCompare(b.name)).forEach((v) => {
      const o = document.createElement('option');
      o.value = v.name;
      o.textContent = v.name + ' (' + v.lang + ')';
      sel.appendChild(o);
    });
    sel.value = keep;
  }
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = fillVoices;

  $('s-testvoice').addEventListener('click', () => {
    window.api.testVoice({ voiceName: $('s-voicename').value, voicePitch: $('s-pitch').value, voiceRate: $('s-rate').value });
  });

  // Sliders fill up to the thumb and show their value.
  const SLIDERS = {
    's-pitch': ['o-pitch', (v) => v.toFixed(2) + 'x'],
    's-rate': ['o-rate', (v) => v.toFixed(2) + 'x'],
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

  // ---------------------------------------------------------------- fill, save, close
  function fill() {
    buildTiles();
    showProvider(settings.provider);
    $('s-prompt').value = settings.systemPrompt;
    countPrompt();
    $('s-voice').checked = !!settings.voiceEnabled;
    fillVoices();
    $('s-voicename').value = settings.voiceName || '';
    $('s-pitch').value = settings.voicePitch || 1.1;
    $('s-rate').value = settings.voiceRate || 1.05;
    $('s-top').checked = !!settings.alwaysOnTop;
    $('s-idle').checked = settings.idleGestures !== false;
    $('s-through').checked = settings.clickThrough !== false;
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
  $('pages').addEventListener('input', (e) => { if (e.target.matches('input, textarea, select')) markDirty(); });
  $('pages').addEventListener('change', (e) => { if (e.target.matches('input, select')) markDirty(); });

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
        voiceEnabled: $('s-voice').checked,
        voiceName: $('s-voicename').value,
        voicePitch: Number($('s-pitch').value) || 1.1,
        voiceRate: Number($('s-rate').value) || 1.05,
        alwaysOnTop: $('s-top').checked,
        idleGestures: $('s-idle').checked,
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
      buildTiles();
      showProvider(editingProvider);
      showTokenState();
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
    if (dirty) { updateScaleHint(); return; }
    fill();
  });

  // opts.focus 'token': her updater asks for a new token there.
  window.api.on('settings:focus', (opts) => {
    if (opts && opts.focus === 'token') {
      showPage('updates');
      const box = $('s-token');
      box.focus();
      $('s-tokenhint').textContent = 'Paste a new token here, then press Check now.';
    }
  });

  fill();
  let start = 'ai';
  try { start = localStorage.getItem('settingsPage') || 'ai'; } catch { /* first time */ }
  showPage(start);
})();
