(function () {
  'use strict';

  var STORAGE_KEY = 'pomodoro_soundboard_v1';
  var DONUT_CIRCUMFERENCE = 2 * Math.PI * 72; // 452.39

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function yesterdayKey() {
    var d = new Date(Date.now() - 86400000);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function loadState() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {
      // Ignore storage errors
    }
    return { sessions: 0, streak: 0, lastFocusDate: null, tasks: [] };
  }

  function saveState(state) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage errors
    }
  }

  var persisted = loadState();

  // Bottom Navigation & View Switching
  var navBtns = document.querySelectorAll('.nav-btn');
  var views = document.querySelectorAll('.view');
  var goSoundsBanner = document.getElementById('go-sounds-banner');

  function switchView(viewId) {
    for (var i = 0; i < views.length; i++) {
      if (views[i].id === viewId) {
        views[i].classList.add('active');
      } else {
        views[i].classList.remove('active');
      }
    }
    for (var j = 0; j < navBtns.length; j++) {
      var target = navBtns[j].getAttribute('data-view');
      if (target === viewId) {
        navBtns[j].classList.add('active');
        navBtns[j].setAttribute('aria-current', 'page');
      } else {
        navBtns[j].classList.remove('active');
        navBtns[j].removeAttribute('aria-current');
      }
    }
  }

  for (var n = 0; n < navBtns.length; n++) {
    navBtns[n].addEventListener('click', function () {
      switchView(this.getAttribute('data-view'));
    });
  }

  goSoundsBanner.addEventListener('click', function () {
    switchView('view-sounds');
  });

  // Audio Engine (Web Audio API + webkitAudioContext)
  var AudioCtx = window.AudioContext || window.webkitAudioContext;
  var audioCtx = null;
  var masterGain = null;
  var isMuted = false;

  var soundDefs = {
    brown: { label: 'Brown Noise', active: false, volume: 0.55, node: null, gain: null },
    pink: { label: 'Pink Noise', active: false, volume: 0.40, node: null, gain: null },
    rain: { label: 'Rain', active: false, volume: 0.45, node: null, gain: null },
    drone: { label: 'Lo-Fi Drone', active: false, volume: 0.35, node: null, gain: null }
  };

  function ensureAudio() {
    if (!AudioCtx) return null;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = isMuted ? 0 : 1;
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function createNoiseBuffer(ctx, type) {
    var bufferSize = ctx.sampleRate * 3;
    var buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    var output = buffer.getChannelData(0);
    var i;

    if (type === 'brown') {
      var lastOut = 0.0;
      for (i = 0; i < bufferSize; i++) {
        var white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 3.2;
      }
    } else if (type === 'pink') {
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (i = 0; i < bufferSize; i++) {
        var w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        output[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.06;
        b6 = w * 0.115926;
      }
    } else {
      for (i = 0; i < bufferSize; i++) {
        output[i] = (Math.random() * 2 - 1) * 0.5;
      }
    }
    return buffer;
  }

  function startSoundChannel(name) {
    var ctx = ensureAudio();
    if (!ctx) return;
    var ch = soundDefs[name];
    if (ch.node) return;

    var chGain = ctx.createGain();
    chGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    chGain.gain.linearRampToValueAtTime(ch.volume * 0.65, ctx.currentTime + 0.25);
    chGain.connect(masterGain);
    ch.gain = chGain;

    if (name === 'brown' || name === 'pink') {
      var src = ctx.createBufferSource();
      src.buffer = createNoiseBuffer(ctx, name);
      src.loop = true;

      var lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = name === 'brown' ? 420 : 1800;

      src.connect(lpf);
      lpf.connect(chGain);
      src.start();
      ch.node = { stop: function () { try { src.stop(); } catch (e) {} } };
    } else if (name === 'rain') {
      var rainSrc = ctx.createBufferSource();
      rainSrc.buffer = createNoiseBuffer(ctx, 'rain');
      rainSrc.loop = true;

      var bpf = ctx.createBiquadFilter();
      bpf.type = 'bandpass';
      bpf.frequency.value = 1100;
      bpf.Q.value = 0.6;

      var lfo = ctx.createOscillator();
      var lfoGain = ctx.createGain();
      lfo.frequency.value = 0.18;
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain);
      lfoGain.connect(bpf.frequency);

      rainSrc.connect(bpf);
      bpf.connect(chGain);
      rainSrc.start();
      lfo.start();
      ch.node = {
        stop: function () {
          try { rainSrc.stop(); } catch (e) {}
          try { lfo.stop(); } catch (e) {}
        }
      };
    } else if (name === 'drone') {
      var freqs = [110, 164.81, 220];
      var oscs = [];
      var droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 380;
      droneFilter.connect(chGain);

      for (var i = 0; i < freqs.length; i++) {
        var osc = ctx.createOscillator();
        osc.type = i === 1 ? 'triangle' : 'sine';
        osc.frequency.value = freqs[i];
        var oscGain = ctx.createGain();
        oscGain.gain.value = i === 0 ? 0.22 : 0.12;
        osc.connect(oscGain);
        oscGain.connect(droneFilter);
        osc.start();
        oscs.push(osc);
      }

      ch.node = {
        stop: function () {
          for (var j = 0; j < oscs.length; j++) {
            try { oscs[j].stop(); } catch (e) {}
          }
        }
      };
    }
  }

  function stopSoundChannel(name) {
    var ch = soundDefs[name];
    if (!ch.node) return;
    var nodeRef = ch.node;
    var gainRef = ch.gain;
    ch.node = null;
    ch.gain = null;

    if (audioCtx && gainRef) {
      var now = audioCtx.currentTime;
      gainRef.gain.cancelScheduledValues(now);
      gainRef.gain.setValueAtTime(Math.max(gainRef.gain.value, 0.0001), now);
      gainRef.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      window.setTimeout(function () {
        nodeRef.stop();
      }, 200);
    } else {
      nodeRef.stop();
    }
  }

  function playCompletionChime() {
    var ctx = ensureAudio();
    if (!ctx) return;
    var notes = [523.25, 659.25, 783.99];
    var now = ctx.currentTime;

    for (var i = 0; i < notes.length; i++) {
      var osc = ctx.createOscillator();
      var g = ctx.createGain();
      var start = now + i * 0.14;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.18, start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.95);
    }
  }

  // Pomodoro Timer (Drift-Free Date.now() Delta)
  var timerMode = 'focus';
  var totalSeconds = 25 * 60;
  var remainingMs = totalSeconds * 1000;
  var isRunning = false;
  var endTimestamp = 0;
  var tickInterval = null;

  var timerDisplayEl = document.getElementById('timer-display');
  var phaseLabelEl = document.getElementById('timer-phase-label');
  var statusPillEl = document.getElementById('timer-status-pill');
  var heroSubEl = document.getElementById('hero-sub-label');
  var heroProgressEl = document.getElementById('hero-progress-fill');
  var startPauseBtn = document.getElementById('start-pause-btn');
  var startPauseLabel = document.getElementById('start-pause-label');
  var iconPlay = document.getElementById('icon-play');
  var iconPause = document.getElementById('icon-pause');
  var resetBtn = document.getElementById('reset-btn');
  var customRow = document.getElementById('custom-row');
  var customInput = document.getElementById('custom-minutes');
  var applyCustomBtn = document.getElementById('apply-custom-btn');

  var modeLabels = {
    focus: 'FOCUS SESSION',
    short: 'SHORT BREAK',
    long: 'LONG BREAK',
    custom: 'CUSTOM SESSION'
  };

  function renderTimer() {
    var secs = Math.ceil(remainingMs / 1000);
    if (secs < 0) secs = 0;
    var mins = Math.floor(secs / 60);
    var remSecs = secs % 60;
    timerDisplayEl.textContent = pad2(mins) + ':' + pad2(remSecs);
    phaseLabelEl.textContent = modeLabels[timerMode] || 'FOCUS SESSION';

    var progress = totalSeconds > 0 ? (remainingMs / (totalSeconds * 1000)) : 0;
    if (progress < 0) progress = 0;
    if (progress > 1) progress = 1;
    heroProgressEl.style.width = (progress * 100).toFixed(2) + '%';
  }

  function updatePlayButtonUI() {
    if (isRunning) {
      startPauseLabel.textContent = 'Pause';
      statusPillEl.textContent = 'RUNNING';
      heroSubEl.textContent = 'Stay locked in';
      iconPlay.classList.add('hidden');
      iconPause.classList.remove('hidden');
    } else {
      startPauseLabel.textContent = 'Start';
      statusPillEl.textContent = remainingMs < totalSeconds * 1000 && remainingMs > 0 ? 'PAUSED' : 'READY';
      heroSubEl.textContent = remainingMs === 0 ? 'Session complete!' : 'Tap Start to lock in';
      iconPlay.classList.remove('hidden');
      iconPause.classList.add('hidden');
    }
  }

  function recordCompletedFocus() {
    var today = todayKey();
    persisted.sessions = (persisted.sessions || 0) + 1;
    if (persisted.lastFocusDate !== today) {
      if (persisted.lastFocusDate === yesterdayKey()) {
        persisted.streak = (persisted.streak || 0) + 1;
      } else {
        persisted.streak = 1;
      }
      persisted.lastFocusDate = today;
    }
    saveState(persisted);
    renderStats();
  }

  function tick() {
    if (!isRunning) return;
    remainingMs = endTimestamp - Date.now();
    if (remainingMs <= 0) {
      remainingMs = 0;
      isRunning = false;
      window.clearInterval(tickInterval);
      tickInterval = null;
      renderTimer();
      updatePlayButtonUI();
      playCompletionChime();
      if (timerMode === 'focus' || timerMode === 'custom') {
        recordCompletedFocus();
      }
      return;
    }
    renderTimer();
  }

  function startTimer() {
    ensureAudio();
    if (remainingMs <= 0) {
      remainingMs = totalSeconds * 1000;
    }
    isRunning = true;
    endTimestamp = Date.now() + remainingMs;
    updatePlayButtonUI();
    if (tickInterval) window.clearInterval(tickInterval);
    tickInterval = window.setInterval(tick, 200);
  }

  function pauseTimer() {
    if (!isRunning) return;
    remainingMs = Math.max(0, endTimestamp - Date.now());
    isRunning = false;
    if (tickInterval) {
      window.clearInterval(tickInterval);
      tickInterval = null;
    }
    updatePlayButtonUI();
    renderTimer();
  }

  function resetTimer() {
    pauseTimer();
    remainingMs = totalSeconds * 1000;
    updatePlayButtonUI();
    renderTimer();
  }

  startPauseBtn.addEventListener('click', function () {
    if (isRunning) pauseTimer();
    else startTimer();
  });

  resetBtn.addEventListener('click', resetTimer);

  // Mode Pills
  var modePills = document.querySelectorAll('.mode-pill');
  for (var t = 0; t < modePills.length; t++) {
    modePills[t].addEventListener('click', function () {
      for (var k = 0; k < modePills.length; k++) {
        modePills[k].classList.remove('active');
        modePills[k].setAttribute('aria-selected', 'false');
      }
      this.classList.add('active');
      this.setAttribute('aria-selected', 'true');

      timerMode = this.getAttribute('data-mode');
      if (timerMode === 'custom') {
        customRow.classList.remove('hidden');
        var val = parseInt(customInput.value, 10) || 45;
        totalSeconds = Math.max(1, Math.min(180, val)) * 60;
      } else {
        customRow.classList.add('hidden');
        totalSeconds = parseInt(this.getAttribute('data-minutes'), 10) * 60;
      }
      resetTimer();
    });
  }

  applyCustomBtn.addEventListener('click', function () {
    var val = parseInt(customInput.value, 10);
    if (isNaN(val) || val < 1) val = 1;
    if (val > 180) val = 180;
    customInput.value = val;
    totalSeconds = val * 60;
    resetTimer();
  });

  // Soundboard UI & Master Mute Sync
  var activeMixSummaryEl = document.getElementById('active-mix-summary');
  var masterMuteBtn = document.getElementById('master-mute-btn');
  var masterMuteLabel = document.getElementById('master-mute-label');
  var quickMuteBtn = document.getElementById('quick-mute-btn');
  var quickMuteLabel = document.getElementById('quick-mute-label');
  var quickVolOn = document.getElementById('quick-vol-on');
  var quickVolOff = document.getElementById('quick-vol-off');

  function updateMixSummary() {
    var activeNames = [];
    var keys = ['brown', 'pink', 'rain', 'drone'];
    for (var i = 0; i < keys.length; i++) {
      if (soundDefs[keys[i]].active) {
        activeNames.push(soundDefs[keys[i]].label);
      }
    }
    if (activeNames.length === 0) {
      activeMixSummaryEl.textContent = 'No sounds active — Tap to mix';
    } else {
      activeMixSummaryEl.textContent = activeNames.join(' + ');
    }
  }

  function syncMuteUI() {
    masterMuteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
    quickMuteBtn.setAttribute('aria-pressed', isMuted ? 'true' : 'false');
    if (isMuted) {
      masterMuteBtn.classList.add('muted');
      masterMuteLabel.textContent = 'Muted';
      quickMuteBtn.classList.add('muted');
      quickMuteLabel.textContent = 'Muted';
      quickVolOn.classList.add('hidden');
      quickVolOff.classList.remove('hidden');
    } else {
      masterMuteBtn.classList.remove('muted');
      masterMuteLabel.textContent = 'Mute All';
      quickMuteBtn.classList.remove('muted');
      quickMuteLabel.textContent = 'Audio On';
      quickVolOn.classList.remove('hidden');
      quickVolOff.classList.add('hidden');
    }
    if (masterGain && audioCtx) {
      masterGain.gain.setTargetAtTime(isMuted ? 0 : 1, audioCtx.currentTime, 0.04);
    }
  }

  function toggleMasterMute() {
    ensureAudio();
    isMuted = !isMuted;
    syncMuteUI();
  }

  masterMuteBtn.addEventListener('click', toggleMasterMute);
  quickMuteBtn.addEventListener('click', toggleMasterMute);

  var toggleBtns = document.querySelectorAll('.sound-card-btn');
  for (var s = 0; s < toggleBtns.length; s++) {
    toggleBtns[s].addEventListener('click', function () {
      var name = this.getAttribute('data-toggle');
      var ch = soundDefs[name];
      var card = document.querySelector('.sound-card[data-sound="' + name + '"]');
      var stateBadge = document.querySelector('[data-state="' + name + '"]');
      ch.active = !ch.active;
      this.setAttribute('aria-pressed', ch.active ? 'true' : 'false');
      if (ch.active) {
        if (card) card.classList.add('active');
        if (stateBadge) stateBadge.textContent = 'ON';
        startSoundChannel(name);
      } else {
        if (card) card.classList.remove('active');
        if (stateBadge) stateBadge.textContent = 'OFF';
        stopSoundChannel(name);
      }
      updateMixSummary();
    });
  }

  var sliders = document.querySelectorAll('.sound-slider');
  for (var sl = 0; sl < sliders.length; sl++) {
    sliders[sl].addEventListener('input', function () {
      var name = this.getAttribute('data-slider');
      var pct = parseInt(this.value, 10);
      var ch = soundDefs[name];
      ch.volume = pct / 100;
      var valEl = document.querySelector('[data-val="' + name + '"]');
      if (valEl) valEl.textContent = pct + '%';

      if (ch.active && ch.gain && audioCtx) {
        ch.gain.gain.setTargetAtTime(ch.volume * 0.65, audioCtx.currentTime, 0.05);
      }
    });
  }

  // Session Tasks & Donut Stats
  var statSessionsEl = document.getElementById('stat-sessions');
  var statStreakEl = document.getElementById('stat-streak');
  var donutStreakBadgeEl = document.getElementById('donut-streak-badge');
  var donutValueEl = document.getElementById('donut-value');
  var tasksDonutFillEl = document.getElementById('tasks-donut-fill');
  var taskForm = document.getElementById('task-form');
  var taskInput = document.getElementById('task-input');
  var taskListEl = document.getElementById('task-list');
  var taskEmptyEl = document.getElementById('task-empty');

  function renderStats() {
    statSessionsEl.textContent = persisted.sessions || 0;
    var streakText = (persisted.streak || 0) + 'd';
    statStreakEl.textContent = streakText;
    donutStreakBadgeEl.textContent = streakText + ' streak';
  }

  function renderTasks() {
    var tasks = persisted.tasks || [];
    taskListEl.innerHTML = '';
    var doneCount = 0;

    for (var i = 0; i < tasks.length; i++) {
      var task = tasks[i];
      if (task.done) doneCount++;

      var li = document.createElement('li');
      li.className = 'task-item' + (task.done ? ' done' : '');

      var checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'task-check';
      checkBtn.setAttribute('aria-label', task.done ? 'Mark incomplete' : 'Mark complete');
      checkBtn.setAttribute('data-idx', i);
      if (task.done) {
        checkBtn.innerHTML = '<svg class="icon-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      }
      checkBtn.addEventListener('click', function () {
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        persisted.tasks[idx].done = !persisted.tasks[idx].done;
        saveState(persisted);
        renderTasks();
      });

      var span = document.createElement('span');
      span.className = 'task-text';
      span.textContent = task.text;

      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'task-del';
      delBtn.setAttribute('aria-label', 'Delete task');
      delBtn.setAttribute('data-idx', i);
      delBtn.innerHTML = '<svg class="icon-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
      delBtn.addEventListener('click', function () {
        var idx = parseInt(this.getAttribute('data-idx'), 10);
        persisted.tasks.splice(idx, 1);
        saveState(persisted);
        renderTasks();
      });

      li.appendChild(checkBtn);
      li.appendChild(span);
      li.appendChild(delBtn);
      taskListEl.appendChild(li);
    }

    donutValueEl.textContent = doneCount + '/' + tasks.length;
    var ratio = tasks.length > 0 ? doneCount / tasks.length : 0;
    tasksDonutFillEl.style.strokeDashoffset = (DONUT_CIRCUMFERENCE * (1 - ratio)).toFixed(2);

    if (tasks.length === 0) {
      taskEmptyEl.classList.remove('hidden');
    } else {
      taskEmptyEl.classList.add('hidden');
    }
  }

  taskForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = taskInput.value.trim();
    if (!text) return;
    if (!persisted.tasks) persisted.tasks = [];
    persisted.tasks.push({ text: text, done: false });
    taskInput.value = '';
    saveState(persisted);
    renderTasks();
  });

  // Initial render
  renderStats();
  renderTasks();
  renderTimer();
  updatePlayButtonUI();
  updateMixSummary();

  // Android APK Auto-Updater Bridge
  var bridge = window.AndroidUpdater;
  if (bridge) {
    var verPill = document.getElementById('app-version-pill');
    var updBanner = document.getElementById('update-banner');
    var updMsg = document.getElementById('update-msg');
    var updBtn = document.getElementById('update-action-btn');
    var updClose = document.getElementById('update-dismiss-btn');
    var pendingUrl = '';
    var needsPerm = false;
    var curVer = bridge.getAppVersion ? bridge.getAppVersion() : '1.0.0';

    verPill.textContent = 'v' + curVer;
    verPill.classList.remove('hidden');

    window.__onUpdateStatus = function (d) {
      if (!d) return;
      if (d.state === 'available') {
        pendingUrl = d.url || '';
        needsPerm = false;
        updMsg.textContent = 'Update v' + d.latest + ' ready';
        updBtn.textContent = 'Install';
        updBtn.disabled = false;
        updBanner.classList.remove('hidden');
      } else if (d.state === 'downloading') {
        updMsg.textContent = 'Downloading ' + (d.progress || 0) + '%';
        updBtn.disabled = true;
      } else if (d.state === 'ready') {
        updMsg.textContent = 'Opening installer...';
        updBtn.disabled = false;
      } else if (d.state === 'permission') {
        needsPerm = true;
        updMsg.textContent = 'Allow app installs, then tap Retry';
        updBtn.textContent = 'Settings';
        updBtn.disabled = false;
        updBanner.classList.remove('hidden');
      } else if (d.state === 'uptodate' && !d.silent) {
        verPill.textContent = 'Latest';
        window.setTimeout(function () { verPill.textContent = 'v' + curVer; }, 2000);
      } else if (d.state === 'error') {
        updMsg.textContent = d.message || 'Update check failed';
        updBtn.disabled = false;
        updBanner.classList.remove('hidden');
      }
    };

    verPill.addEventListener('click', function () {
      verPill.textContent = '...';
      bridge.checkForUpdate(false);
    });

    updBtn.addEventListener('click', function () {
      if (needsPerm) {
        bridge.openInstallSettings();
        needsPerm = false;
        updBtn.textContent = 'Retry';
      } else if (updBtn.textContent === 'Retry') {
        bridge.retryInstall();
      } else if (pendingUrl) {
        bridge.downloadAndInstall(pendingUrl);
      }
    });

    updClose.addEventListener('click', function () {
      updBanner.classList.add('hidden');
    });

    window.setTimeout(function () {
      bridge.checkForUpdate(true);
    }, 1500);
  }
})();
