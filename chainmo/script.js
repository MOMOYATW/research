(() => {
  'use strict';

  const data = window.CHAINMO_DATA || {};
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const standalone = new Map();
  const groups = new Set();
  const byId = (id) => document.getElementById(id);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (label, className, action) => {
    const node = element('button', className, label);
    node.type = 'button';
    if (action) node.addEventListener('click', action);
    return node;
  };
  const playIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m5 3 8 5-8 5Z"/></svg>';
  const pauseIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3v10M11 3v10"/></svg>';
  const restartIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6a5.5 5.5 0 1 1 .5 5M3 2v4h4"/></svg>';

  function setButtonIcon(node, icon, label) {
    node.innerHTML = icon;
    node.append(document.createTextNode(label));
  }

  function loadVideo(video) {
    if (!video.getAttribute('src') && video.dataset.src) {
      video.src = video.dataset.src;
      video.preload = 'auto';
      video.load();
    }
  }

  function playStandalone(video) {
    const state = standalone.get(video);
    video.autoplay = Boolean(state?.autoplay);
    loadVideo(video);
    video.play().catch(() => {});
  }

  function pauseStandalone(video) {
    const state = standalone.get(video);
    if (state && !video.paused) state.automaticPause = true;
    video.autoplay = false;
    video.pause();
  }

  const loadingObserver = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      if (isIntersecting) {
        loadVideo(target);
        loadingObserver.unobserve(target);
      }
    });
  }, { rootMargin: '180px 0px' });

  const playbackObserver = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      const state = standalone.get(target);
      if (!state) return;
      state.visible = isIntersecting;
      if (isIntersecting && !state.userPaused && (state.autoplay || !reduceMotion.matches) && !document.hidden) {
        playStandalone(target);
      } else {
        pauseStandalone(target);
      }
    });
  }, { threshold: 0.15 });

  function createMedia(source, label, { grouped = false, controls = true, autoplay = false } = {}) {
    const wrap = element('div', 'media-wrap');
    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.loop = !grouped;
    video.controls = controls;
    video.preload = 'none';
    video.setAttribute('aria-label', label || 'Motion animation');
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    if (source?.src) video.dataset.src = source.src;
    if (source?.poster) video.poster = source.poster;
    wrap.append(video);
    video.addEventListener('error', () => {
      if (!video.getAttribute('src') || wrap.querySelector('.media-error')) return;
      const note = element('div', 'media-error');
      note.append(element('span', '', 'This clip could not be loaded.'));
      if (video.dataset.src) {
        const link = element('a', '', 'Open video');
        link.href = video.dataset.src;
        link.target = '_blank';
        link.rel = 'noopener';
        note.append(link);
      }
      wrap.append(note);
    });
    loadingObserver.observe(video);
    if (!grouped) {
      standalone.set(video, { visible: false, userPaused: false, automaticPause: false, autoplay });
      video.addEventListener('pause', () => {
        const state = standalone.get(video);
        if (!state) return;
        if (state.automaticPause) state.automaticPause = false;
        else if (!video.ended) {
          state.userPaused = true;
          video.autoplay = false;
        }
      });
      video.addEventListener('play', () => {
        const state = standalone.get(video);
        if (state) state.userPaused = false;
      });
      playbackObserver.observe(video);
    }
    return { wrap, video };
  }

  function replaceSource(video, source) {
    const wasPlaying = !video.paused;
    const time = video.currentTime || 0;
    pauseStandalone(video);
    video.parentElement.querySelector('.media-error')?.remove();
    video.removeAttribute('src');
    video.dataset.src = source?.src || '';
    if (source?.poster) video.poster = source.poster;
    else video.removeAttribute('poster');
    video.preload = 'none';
    video.load();
    const state = standalone.get(video);
    if (state?.visible) {
      video.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = time % video.duration;
        if (!state.userPaused && (wasPlaying || (!reduceMotion.matches && !document.hidden))) video.play().catch(() => {});
      }, { once: true });
      loadVideo(video);
    } else loadingObserver.observe(video);
  }

  function cleanup(node) {
    groups.forEach((group) => {
      if (node === group.root || node.contains(group.root)) {
        group.disposed = true;
        group.pause();
        groupObserver.unobserve(group.root);
        groups.delete(group);
      }
    });
    node.querySelectorAll('video').forEach((video) => {
      loadingObserver.unobserve(video);
      playbackObserver.unobserve(video);
      standalone.delete(video);
      video.pause();
      video.removeAttribute('src');
      video.load();
    });
    node.replaceChildren();
  }

  function viewList(item, mode = 'surface') {
    const list = mode === 'normal' ? item.normalViews : item.views;
    if (Array.isArray(list) && list.length) return list;
    return item.src ? [{ src: item.src, poster: item.poster, label: 'View 1 · 0°' }] : [];
  }

  function createViewControls(item, onChange, compact = false) {
    let index = 0;
    let mode = 'surface';
    const root = element('div', compact ? 'card-controls' : 'hero-controls');
    const angles = element('div', compact ? 'angle-dots' : 'segmented-control');
    angles.setAttribute('role', 'group');
    angles.setAttribute('aria-label', `Viewpoints for ${item.title || 'this motion'}`);
    const updateAngles = () => {
      angles.replaceChildren();
      viewList(item, mode).forEach((view, i) => {
        const control = button(compact ? `${i * 90}°` : (view.label || `View ${i + 1} · ${i * 90}°`), compact ? 'angle-button' : '', () => {
          index = i;
          updateAngles();
          onChange(view, mode, index);
          angles.children[i]?.focus({ preventScroll: true });
        });
        control.setAttribute('aria-pressed', String(index === i));
        control.setAttribute('aria-label', view.label || `View ${i + 1}, ${i * 90} degrees`);
        angles.append(control);
      });
    };
    updateAngles();
    root.append(angles);
    if (item.normalViews?.length) {
      const modeControl = button(compact ? 'Normals' : 'Show normals', 'mode-toggle', () => {
        mode = mode === 'surface' ? 'normal' : 'surface';
        index = Math.min(index, viewList(item, mode).length - 1);
        modeControl.textContent = mode === 'surface' ? (compact ? 'Normals' : 'Show normals') : (compact ? 'Surface' : 'Show surface');
        modeControl.setAttribute('aria-pressed', String(mode === 'normal'));
        updateAngles();
        onChange(viewList(item, mode)[index], mode, index);
      });
      modeControl.setAttribute('aria-pressed', 'false');
      root.append(modeControl);
    }
    return root;
  }

  function renderHero() {
    const cases = data.hero?.length ? data.hero : (data.generation || []).slice(0, 4);
    if (!cases.length) return;
    const mount = byId('hero-mount');
    const unit = cases.every((item) => item.id?.startsWith('opening-set-')) ? 'set' : 'case';
    cleanup(mount);
    let current = 0;
    const stage = element('div', 'case-stage');
    const viewport = element('div', 'case-viewport');
    viewport.id = 'case-slides';
    const slide = element('article', 'case-slide');
    slide.setAttribute('role', 'group');
    slide.setAttribute('aria-roledescription', 'slide');
    viewport.append(slide);
    const previous = button('', 'case-arrow case-prev');
    previous.setAttribute('aria-label', `Previous ${unit}`);
    previous.setAttribute('aria-controls', 'case-slides');
    previous.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>';
    const next = button('', 'case-arrow case-next');
    next.setAttribute('aria-label', `Next ${unit}`);
    next.setAttribute('aria-controls', 'case-slides');
    next.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>';
    stage.append(viewport, previous, next);
    previous.hidden = next.hidden = cases.length < 2;
    const navigation = element('div', 'case-navigation');
    navigation.hidden = cases.length < 2;
    const counter = element('p', 'case-counter');
    const counterCurrent = element('span', '', '01');
    counterCurrent.id = 'case-current';
    counter.append(counterCurrent, element('span', 'case-divider', '/'), document.createTextNode(String(cases.length).padStart(2, '0')));
    const dots = element('div', 'case-dots');
    dots.setAttribute('role', 'group');
    dots.setAttribute('aria-label', `Choose a ${unit}`);
    navigation.append(counter, dots, element('span', 'case-nav-label', unit === 'set' ? '8 examples per set' : 'Generation examples'));
    const extra = element('div', 'hero-extra');
    const prompt = element('p', 'hero-prompt');
    const controls = element('div');
    extra.append(prompt, controls);
    const announcement = element('p', 'visually-hidden case-announcement');
    announcement.setAttribute('role', 'status');
    announcement.setAttribute('aria-live', 'polite');
    mount.append(stage, navigation, extra, announcement);
    const showCase = (index) => {
      current = (index + cases.length) % cases.length;
      const item = cases[current];
      cleanup(slide);
      const first = viewList(item)[0] || {};
      const media = createMedia({ ...first, poster: first.poster || item.poster }, `${item.title}: ${item.prompt || 'generated motion'}`);
      slide.append(media.wrap);
      slide.setAttribute('aria-label', `${item.title}, ${unit} ${current + 1} of ${cases.length}`);
      prompt.replaceChildren(element('strong', '', item.title), document.createTextNode(item.prompt ? ` — “${item.prompt}”` : ''));
      viewport.style.aspectRatio = item.aspectRatio || '2688 / 1280';
      controls.replaceChildren();
      const multipleViews = viewList(item).length > 1;
      controls.hidden = !multipleViews;
      if (multipleViews) controls.append(createViewControls(item, (view) => replaceSource(media.video, view)));
      Array.from(dots.children).forEach((node, i) => node.setAttribute('aria-pressed', String(i === current)));
      counterCurrent.textContent = String(current + 1).padStart(2, '0');
      announcement.textContent = `${unit === 'set' ? 'Set' : 'Case'} ${current + 1} of ${cases.length}: ${item.title}.`;
    };
    cases.forEach((item, index) => {
      const control = button('', 'case-dot', () => showCase(index));
      control.setAttribute('aria-label', `Show ${unit} ${index + 1}: ${item.title}`);
      control.setAttribute('aria-controls', 'case-slides');
      const number = element('span', '', String(index + 1).padStart(2, '0'));
      number.setAttribute('aria-hidden', 'true');
      control.append(number);
      dots.append(control);
    });
    previous.addEventListener('click', () => showCase(current - 1));
    next.addEventListener('click', () => showCase(current + 1));
    byId('overview').addEventListener('keydown', (event) => {
      if (cases.length < 2 || event.altKey || event.ctrlKey || event.metaKey || event.target.closest('video,input,select,textarea,a') || event.target.closest('.hero-controls')) return;
      const choices = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: cases.length - 1 };
      if (!(event.key in choices)) return;
      event.preventDefault();
      showCase(choices[event.key]);
    });
    let gesture = null;
    viewport.addEventListener('pointerdown', (event) => {
      if (cases.length < 2 || !event.isPrimary || event.button !== 0 || event.pointerType === 'mouse') return;
      const bounds = viewport.getBoundingClientRect();
      if (event.clientY > bounds.bottom - 60) return;
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    viewport.addEventListener('pointerup', (event) => {
      if (!gesture || gesture.id !== event.pointerId) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      gesture = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) showCase(current + (dx < 0 ? 1 : -1));
    });
    viewport.addEventListener('pointercancel', () => { gesture = null; });
    showCase(0);
  }

  function ready(video) {
    if (video.readyState >= 3 || video.error) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        video.removeEventListener('canplay', finish);
        video.removeEventListener('error', finish);
        resolve();
      };
      const timer = setTimeout(finish, 10000);
      video.addEventListener('canplay', finish, { once: true });
      video.addEventListener('error', finish, { once: true });
    });
  }

  const groupObserver = new IntersectionObserver((entries) => {
    entries.forEach(({ target, isIntersecting }) => {
      const group = [...groups].find((item) => item.root === target);
      if (!group) return;
      group.visible = isIntersecting;
      if (isIntersecting && !group.userPaused && !document.hidden) group.play();
      else if (!isIntersecting) group.pause();
    });
  }, { threshold: 0.08 });

  function makeSynchronizedClips(clips, label) {
    const root = element('div', 'synchronized-media');
    const grid = element('div', 'comparison-grid');
    const transport = element('div', 'transport-controls');
    const videos = [];
    const play = button('', 'transport-button');
    const restart = button('', 'transport-button');
    setButtonIcon(play, playIcon, 'Play together');
    setButtonIcon(restart, restartIcon, 'Restart');
    play.setAttribute('aria-label', `Play or pause ${label}`);
    restart.setAttribute('aria-label', `Restart ${label}`);
    transport.append(play, restart);
    clips.filter((clip) => clip?.src).forEach((clip) => {
      const ours = /chainmo/i.test(clip.name || '');
      const cell = element('div', `comparison-cell${ours ? ' is-ours' : ''}`);
      const name = element('p', `method-label${ours ? ' ours' : ''}`);
      if (ours) name.append(element('span', 'ours-dot'));
      name.append(document.createTextNode(clip.name || 'Generated motion'));
      const media = createMedia(clip, `${label}, ${clip.name || 'motion'}`, { grouped: true, controls: false });
      cell.append(name, media.wrap);
      grid.append(cell);
      videos.push(media.video);
    });
    root.append(grid, transport);
    let operation = 0;
    const state = {
      root, videos, visible: false, playing: false, pending: false, userPaused: false, disposed: false,
      async play(reset = false) {
        if (state.disposed || !videos.length || (state.pending && !reset)) return;
        const request = ++operation;
        state.pending = true;
        videos.forEach(loadVideo);
        await Promise.all(videos.map(ready));
        if (request !== operation || state.disposed || document.hidden) return;
        const active = videos.filter((video) => !video.error);
        if (!active.length || active.some((video) => video.readyState < 3)) { state.pending = false; return; }
        state.playing = false;
        const start = reset ? 0 : (active[0].currentTime || 0);
        active.forEach((video) => { if (Number.isFinite(video.duration) && video.duration > 0 && Math.abs(video.currentTime - start) > .025) video.currentTime = Math.min(start, Math.max(0, video.duration - .03)); });
        const results = await Promise.allSettled(active.map((video) => video.play()));
        if (request !== operation || state.disposed) { active.forEach((video) => video.pause()); return; }
        state.pending = false;
        state.playing = results.some((result) => result.status === 'fulfilled');
        setButtonIcon(play, state.playing ? pauseIcon : playIcon, state.playing ? 'Pause together' : 'Play together');
        play.setAttribute('aria-pressed', String(state.playing));
      },
      pause() {
        ++operation;
        state.pending = false;
        videos.forEach((video) => video.pause());
        state.playing = false;
        setButtonIcon(play, playIcon, 'Play together');
        play.setAttribute('aria-pressed', 'false');
      }
    };
    play.addEventListener('click', () => {
      if (state.playing) { state.userPaused = true; state.pause(); }
      else { state.userPaused = false; state.play(); }
    });
    restart.addEventListener('click', () => { state.userPaused = false; state.play(true); });
    videos.forEach((video) => {
      video.addEventListener('ended', () => { if (state.playing && state.visible) state.play(true); });
      video.addEventListener('waiting', () => { if (state.playing && video.readyState < 3) state.pause(); });
      video.addEventListener('canplay', () => {
        if (state.visible && !state.playing && !state.pending && !state.userPaused && !document.hidden) state.play();
      });
    });
    groups.add(state);
    groupObserver.observe(root);
    return { root, transport, state };
  }

  setInterval(() => {
    groups.forEach((group) => {
      if (!group.playing || !group.visible || document.hidden) return;
      const active = group.videos.filter((video) => !video.error && video.readyState >= 2);
      if (active.length < 2) return;
      const master = active[0];
      const duration = Math.min(...active.map((video) => video.duration).filter((value) => Number.isFinite(value) && value > 0));
      if (master.currentTime >= duration - .03) { group.play(true); return; }
      active.slice(1).forEach((video) => {
        if (Math.abs(video.currentTime - master.currentTime) > .14) video.currentTime = master.currentTime;
      });
    });
  }, 180);

  function renderComparisons() {
    const cases = data.comparisons || [];
    if (!cases.length) { byId('comparisons').hidden = true; return; }
    const mount = byId('comparison-mount');
    const sets = Array.from({ length: Math.ceil(cases.length / 6) }, (_, i) => cases.slice(i * 6, i * 6 + 6));
    const tabs = element('div', 'comparison-tabs paired-set-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Qualitative comparison sets');
    const hint = element('p', 'comparison-scroll-hint paired-scroll-hint', 'Scroll horizontally to compare all four methods and their normals.');
    const panel = element('div', 'comparison-panel paired-set-panel');
    panel.id = 'comparison-set-panel';
    panel.setAttribute('role', 'tabpanel');
    const note = element('p', 'comparison-footnote', 'Each surface clip is paired with its own world-space normal visualization. Blue and orange lines trace corresponding endpoints over the past 0.75 seconds. AnyTop-T is the text-conditioned adaptation of AnyTop.');
    mount.append(tabs, hint, panel, note);
    const controls = [];
    const show = (index, focus = false) => {
      cleanup(panel);
      controls.forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
      });
      panel.setAttribute('aria-labelledby', controls[index].id);
      if (focus) controls[index].focus({ preventScroll: true });
      const scroller = element('div', 'comparison-scroller paired-scroller');
      scroller.tabIndex = 0;
      scroller.setAttribute('role', 'region');
      scroller.setAttribute('aria-label', 'Six comparison rows; scroll horizontally to see all eight videos per row');
      const table = element('div', 'paired-table');
      const heading = element('div', 'paired-method-headings');
      sets[index][0].methods.forEach((method) => {
        const name = element('div', 'paired-method-name');
        const title = element('strong', /chainmo/i.test(method.name) ? 'ours' : '');
        title.append(element('span', /chainmo/i.test(method.name) ? 'paired-method-title' : '', method.name));
        if (/chainmo/i.test(method.name)) title.append(element('span', 'paired-ours-tag', ' (Ours)'));
        const kinds = element('div', 'paired-kind-labels');
        kinds.append(element('span', '', 'Surface'), element('span', '', 'Normal + trails'));
        name.append(title, kinds);
        heading.append(name);
      });
      table.append(heading);
      sets[index].forEach((item, rowIndex) => {
        const row = element('article', 'paired-comparison-row');
        row.dataset.caseId = item.id;
        row.setAttribute('aria-label', item.title);
        const prompt = element('div', 'paired-row-heading');
        const text = element('p', 'paired-row-prompt');
        text.append(element('span', 'action-index', String(index * 6 + rowIndex + 1).padStart(2, '0')),
          element('span', 'action-copy', item.prompt));
        const clips = item.methods.flatMap((method) => [
          { ...method, name: method.name + ' · Surface' },
          { ...method.normal, name: method.name + ' · Normal + trajectories' }
        ]);
        const group = makeSynchronizedClips(clips, item.title + ' comparison');
        group.root.classList.add('paired-comparison');
        const grid = group.root.querySelector('.comparison-grid');
        const cells = Array.from(grid.children);
        item.methods.forEach((method, methodIndex) => {
          const pair = element('div', 'paired-method-pair');
          pair.setAttribute('role', 'group');
          pair.setAttribute('aria-label', method.name + ': surface and normal with trajectories');
          pair.append(cells[methodIndex * 2], cells[methodIndex * 2 + 1]);
          grid.append(pair);
        });
        group.transport.classList.add('paired-row-transport');
        prompt.append(text, group.transport);
        row.append(prompt, group.root);
        table.append(row);
      });
      scroller.append(table);
      panel.append(scroller);
    };
    sets.forEach((_set, index) => {
      const tab = button('Set ' + (index + 1), 'comparison-tab', () => show(index));
      tab.id = 'comparison-set-tab-' + (index + 1);
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', panel.id);
      tab.addEventListener('keydown', (event) => {
        const targets = { ArrowLeft: (index + sets.length - 1) % sets.length,
          ArrowRight: (index + 1) % sets.length, Home: 0, End: sets.length - 1 };
        if (!(event.key in targets)) return;
        event.preventDefault();
        show(targets[event.key], true);
      });
      controls.push(tab);
      tabs.append(tab);
    });
    show(0);
  }

  function renderVideoConditioned(cases) {
    if (!cases.length) return;
    const mount = byId('video-mount');
    if (cases.some((item) => !item.output?.src || !item.normal?.src)) {
      mount.append(element('p', 'video-layout-note',
        'Preview · Surface and normal videos will be added.'));
    }
    const hint = element('p', 'comparison-scroll-hint video-scroll-hint', 'Scroll horizontally to view all six panels.');
    const scroller = element('div', 'video-conditioned-scroller');
    scroller.tabIndex = 0;
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', 'Text and video conditioned generation: four rows of two independent examples');
    const gallery = element('div', 'video-conditioned-gallery');
    for (let start = 0; start < cases.length; start += 2) {
      const examples = cases.slice(start, start + 2);
      const row = element('article', 'video-conditioned-row');
      row.dataset.caseIds = examples.map((item) => item.id).join(',');
      const content = element('div', 'video-conditioned-halves');
      examples.forEach((item, columnIndex) => {
        const half = element('section', 'video-conditioned-half');
        half.dataset.caseId = item.id;
        const prompt = element('div', 'video-conditioned-prompt-heading');
        prompt.append(element('span', 'action-index', String(start + columnIndex + 1).padStart(2, '0')),
          element('span', 'video-conditioned-prompt', item.prompt || 'Text prompt · to be added'));
        if (!item.prompt) prompt.classList.add('is-placeholder');
        const slots = [
          { media: item.input, name: 'Input video', kind: 'input' },
          { media: item.output || item.generated, name: 'Surface', kind: 'surface' },
          { media: item.normal, name: 'Normal + traj', kind: 'normal' }
        ];
        const clips = slots.filter((slot) => slot.media?.src)
          .map((slot) => ({ ...slot.media, name: slot.name }));
        const group = makeSynchronizedClips(clips, item.title + ' conditioned generation');
        group.root.classList.add('video-conditioned-clips');
        group.transport.classList.add('video-conditioned-controls');
        const grid = group.root.querySelector('.comparison-grid');
        const mediaCells = Array.from(grid.children);
        const cells = slots.map((slot) => {
          if (slot.media?.src) return mediaCells.shift();
          const cell = element('div', 'comparison-cell video-placeholder-cell');
          cell.dataset.placeholder = slot.kind;
          cell.append(element('p', 'method-label', slot.name));
          const stage = element('div', 'media-wrap video-render-placeholder');
          stage.setAttribute('role', 'img');
          stage.setAttribute('aria-label', slot.name + ' placeholder: rendering pending');
          cell.append(stage);
          return cell;
        });
        grid.replaceChildren(...cells);
        half.append(prompt, group.root);
        content.append(half);
      });
      row.append(content);
      gallery.append(row);
    }
    scroller.append(gallery);
    mount.append(hint, scroller);
  }

  function renderApplications() {
    const videoCases = data.videoConditioned || [];
    const transfers = data.transfers || data.transfer || [];
    const humans = data.human || [];
    const addCases = (mountId, items, makeClips) => {
      const mount = byId(mountId);
      const gallery = element('div', 'application-gallery');
      items.forEach((item, index) => {
        const clips = makeClips(item);
        const card = element('article', `application-case${clips.length > 2 ? ' has-reference' : ''}`);
        const title = item.title || item.label || `Example ${index + 1}`;
        const heading = element('h4', 'application-title');
        heading.append(element('span', 'application-title-text', title));
        card.append(heading);
        const group = makeSynchronizedClips(clips, title);
        card.append(group.root);
        if (item.prompt || item.caption) card.append(element('p', 'application-caption', item.prompt || item.caption));
        gallery.append(card);
      });
      mount.append(gallery);
    };
    byId('video-section').hidden = !videoCases.length;
    byId('transfer-section').hidden = !transfers.length;
    byId('human-section').hidden = !humans.length;
    if (!videoCases.length && !transfers.length && !humans.length) byId('applications').hidden = true;
    renderVideoConditioned(videoCases);
    addCases('transfer-mount', transfers, (item) => [
      item.source && { ...item.source, name: item.source.name ? `Source · ${item.source.name}` : 'Source motion' },
      ...(item.targets || (item.target ? [item.target] : [])).map((target) => ({ ...target, name: target.name ? `Target · ${target.name}` : 'Target motion' }))
    ].filter(Boolean));
    if (transfers.length) {
      const gallery = byId('transfer-mount').querySelector('.application-gallery');
      const scroller = element('div', 'transfer-gallery-scroller');
      scroller.tabIndex = 0;
      scroller.setAttribute('role', 'region');
      scroller.setAttribute('aria-label', 'Cross-skeleton transfers: two rows, four videos per row');
      const hint = element('p', 'comparison-scroll-hint transfer-scroll-hint', 'Scroll horizontally to see both source and target pairs.');
      gallery.before(hint, scroller);
      scroller.append(gallery);
    }
    humans.forEach((item) => {
      const card = element('article', 'human-card');
      const title = item.title || 'HumanML3D motion';
      const media = createMedia(item, title + ': ' + (item.prompt || ''), { controls: false, autoplay: true });
      media.wrap.style.aspectRatio = item.aspectRatio || '384 / 416';
      const controls = element('div', 'transport-controls human-controls');
      const play = button('', 'transport-button', () => {
        if (media.video.paused) {
          standalone.get(media.video).userPaused = false;
          playStandalone(media.video);
        } else media.video.pause();
      });
      const updatePlay = () => {
        const paused = media.video.paused;
        setButtonIcon(play, paused ? playIcon : pauseIcon, paused ? 'Play' : 'Pause');
        play.setAttribute('aria-label', (paused ? 'Play ' : 'Pause ') + title);
      };
      const restart = button('', 'transport-button', () => {
        standalone.get(media.video).userPaused = false;
        loadVideo(media.video);
        media.video.currentTime = 0;
        playStandalone(media.video);
      });
      setButtonIcon(restart, restartIcon, 'Restart');
      restart.setAttribute('aria-label', 'Restart ' + title);
      media.video.addEventListener('play', updatePlay);
      media.video.addEventListener('pause', updatePlay);
      updatePlay();
      controls.append(play, restart);
      card.append(media.wrap, element('p', 'visually-hidden', item.prompt || title), controls);
      byId('human-mount').append(card);
    });
    if (humans.length) {
      const gallery = byId('human-mount');
      const scroller = element('div', 'human-gallery-scroller');
      scroller.tabIndex = 0;
      scroller.setAttribute('role', 'region');
      scroller.setAttribute('aria-label', 'HumanML3D: two rows, three videos per row');
      const hint = element('p', 'comparison-scroll-hint human-scroll-hint', 'Scroll horizontally to see all three examples in each row.');
      gallery.before(hint, scroller);
      scroller.append(gallery);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      standalone.forEach((_state, video) => pauseStandalone(video));
      groups.forEach((group) => group.pause());
    } else {
      standalone.forEach((state, video) => {
        if (state.visible && !state.userPaused && (state.autoplay || !reduceMotion.matches)) playStandalone(video);
      });
      groups.forEach((group) => { if (group.visible && !group.userPaused) group.play(); });
    }
  });
  // HumanML3D and comparison clips are research content with muted autoplay.
  // Reduced-motion still controls other standalone demos and decorative transitions.
  reduceMotion.addEventListener('change', () => {
    if (reduceMotion.matches) {
      standalone.forEach((state, video) => { if (!state.autoplay) pauseStandalone(video); });
    }
  });

  renderHero();
  renderComparisons();
  renderApplications();
  document.querySelectorAll('.section-links a').forEach((link) => {
    const section = document.querySelector(link.getAttribute('href'));
    if (section?.hidden) link.hidden = true;
  });
})();
