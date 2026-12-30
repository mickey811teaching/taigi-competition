/* ==========================================================================
   reading_speech.js — 台語朗讀題庫（自動臺羅/教羅＋音檔）＆ 新版台語情境式演說模組
   ========================================================================== */
(function (global) {
  'use strict';

  const $ = id => document.getElementById(id);
  const esc = Tailo.esc;

  // ---------- Audio Bell SFX (Web Audio API) ----------
  let bellCtx = null;
  function getBellCtx() {
    if (!bellCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) bellCtx = new Ctx();
    }
    if (bellCtx && bellCtx.state === 'suspended') bellCtx.resume();
    return bellCtx;
  }

  function playBell(kind) {
    try {
      const ctx = getBellCtx();
      if (!ctx) return;
      const ring = (freq, delay, dur) => {
        const t0 = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.28, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.04);
      };
      if (kind === 'short') {
        ring(1046.5, 0, 0.55);
      } else {
        ring(880, 0, 0.45);
        ring(880, 0.48, 0.45);
        ring(1174.6, 0.96, 0.95);
      }
    } catch (e) { /* ignore */ }
  }

  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function fmtMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function countHanChars(paragraphs) {
    const txt = Array.isArray(paragraphs) ? paragraphs.join('') : String(paragraphs || '');
    const m = txt.match(/[\u3400-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/gu);
    return m ? m.length : 0;
  }

  // ---------- IndexedDB Local Audio Persistence ----------
  const AUDIO_DB_NAME = 'taigi_reading_audio_v1';
  const AUDIO_STORE = 'files';
  const AUDIO_URLS_KEY = 'taigi_reading_audio_urls_v1';
  let audioDbPromise = null;

  function openAudioDb() {
    if (audioDbPromise) return audioDbPromise;
    audioDbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { resolve(null); return; }
      const req = indexedDB.open(AUDIO_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
          db.createObjectStore(AUDIO_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return audioDbPromise;
  }

  async function saveLocalAudio(articleId, file) {
    const db = await openAudioDb();
    if (!db) return false;
    return new Promise(resolve => {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).put({
        id: articleId,
        name: file.name,
        type: file.type || 'audio/mpeg',
        blob: file,
        savedAt: Date.now(),
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  }

  async function getLocalAudio(articleId) {
    const db = await openAudioDb();
    if (!db) return null;
    return new Promise(resolve => {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_STORE).get(articleId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  async function deleteLocalAudio(articleId) {
    const db = await openAudioDb();
    if (!db) return;
    return new Promise(resolve => {
      const tx = db.transaction(AUDIO_STORE, 'readwrite');
      tx.objectStore(AUDIO_STORE).delete(articleId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async function listSavedAudioIds() {
    const db = await openAudioDb();
    if (!db) return new Set();
    return new Promise(resolve => {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_STORE).getAllKeys();
      req.onsuccess = () => resolve(new Set(req.result || []));
      req.onerror = () => resolve(new Set());
    });
  }

  function getSavedAudioUrls() {
    try { return JSON.parse(localStorage.getItem(AUDIO_URLS_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }

  function saveAudioUrl(articleId, url) {
    const map = getSavedAudioUrls();
    if (url) map[articleId] = url;
    else delete map[articleId];
    try { localStorage.setItem(AUDIO_URLS_KEY, JSON.stringify(map)); } catch (e) { /* ignore */ }
  }

  // ---------- Ruby Romanization Renderer ----------
  function renderParagraphHTML(text, mode, overrides, scopePrefix, paraIdx) {
    const src = String(text || '');
    if (mode === 'han') {
      return `<p class="reading-plain han-text">${esc(src)}</p>`;
    }
    if (mode === 'pure-tl' || mode === 'pure-poj') {
      const sys = mode === 'pure-poj' ? 'poj' : 'tl';
      const rom = Tailo.textToRomanString(src, sys);
      return `<p class="reading-pure-rom roman-text">${Tailo.romanHTML(rom)}</p>`;
    }

    const isPoj = mode === 'ruby-poj';
    const tokens = Tailo.romanizeText(src);
    const pieces = tokens.map((t, idx) => {
      if (t.isPunct) {
        return `<span class="ruby-punct">${esc(t.text)}</span>`;
      }
      if (t.isInlineRom) {
        const disp = isPoj ? t.poj : t.tl;
        return `<span class="ruby-inline-rom roman-text">${Tailo.romanHTML(disp)}</span>`;
      }
      const key = `${scopePrefix}:${paraIdx}:${idx}`;
      const chosenTL = (overrides && (overrides[key] || overrides[`word:${t.text}`])) || t.tl;
      const dispRom = chosenTL ? (isPoj ? Tailo.tlToPoj(chosenTL) : chosenTL) : '？';
      const hasAlts = t.alts && t.alts.length > 1;
      const cls = ['ruby-tok'];
      if (hasAlts) cls.push('has-alts');
      if (t.unknown) cls.push('is-unknown');
      if (overrides && (overrides[key] || overrides[`word:${t.text}`])) cls.push('is-overridden');

      return `<button type="button" class="${cls.join(' ')}" data-tokkey="${esc(key)}" data-word="${esc(t.text)}" data-tl="${esc(chosenTL)}" data-alts="${esc((t.alts || []).join('|'))}" data-m="${esc(t.m || '')}">` +
        `<span class="ruby-top roman-text">${chosenTL ? Tailo.romanHTML(dispRom) : '—'}</span>` +
        `<span class="ruby-han han-text">${esc(t.text)}</span>` +
        `</button>`;
    }).join('');

    return `<div class="ruby-para">${pieces}</div>`;
  }

  function renderWordInspector(elInspector, btn, mode, onPickAlt) {
    if (!elInspector || !btn) return;
    const word = btn.dataset.word || '';
    const tl = btn.dataset.tl || '';
    const alts = (btn.dataset.alts || '').split('|').filter(Boolean);
    const meaning = btn.dataset.m || '';
    const tokKey = btn.dataset.tokkey || '';
    const poj = tl ? Tailo.tlToPoj(tl) : '';
    const sutianUrl = `https://sutian.moe.edu.tw/zh-hant/tshiau/?lui=tai_su&tsha=${encodeURIComponent(word)}`;

    const altBtns = alts.length > 1
      ? `<div class="wi-alts"><span class="muted">切換又音：</span>${alts.map(a => {
          const disp = mode === 'ruby-poj' ? Tailo.tlToPoj(a) : a;
          const active = a === tl ? ' active' : '';
          return `<button type="button" class="pill wi-alt-btn${active}" data-pick-tl="${esc(a)}" data-tokkey="${esc(tokKey)}" data-word="${esc(word)}">${Tailo.romanHTML(disp)}</button>`;
        }).join('')}</div>`
      : '';

    elInspector.innerHTML = `
      <div class="wi-head">
        <div class="inline-row">
          <strong class="wi-word han-text">${esc(word)}</strong>
          <span class="tag tag-teal roman-text">臺羅：${tl ? Tailo.romanHTML(tl) : '（未收錄）'}</span>
          <span class="tag tag-gold roman-text">教羅：${poj ? Tailo.romanHTML(poj) : '（未收錄）'}</span>
        </div>
        <div class="inline-row">
          <a class="btn btn-sm" href="${sutianUrl}" target="_blank" rel="noopener">🔍 查教育部辭典</a>
          <button type="button" class="btn btn-sm btn-ghost wi-close">✕</button>
        </div>
      </div>
      ${meaning ? `<div class="wi-meaning">📖 釋義：${esc(meaning)}</div>` : '<div class="wi-meaning muted">（單字或專有名詞，可點右側查教育部辭典確認語境音讀）</div>'}
      ${altBtns}
    `;
    elInspector.classList.remove('hidden');

    elInspector.querySelector('.wi-close')?.addEventListener('click', () => {
      elInspector.classList.add('hidden');
    });
    elInspector.querySelectorAll('.wi-alt-btn').forEach(b => {
      b.addEventListener('click', () => {
        if (onPickAlt) onPickAlt(b.dataset.tokkey, b.dataset.word, b.dataset.pickTl);
      });
    });
  }

  // ==========================================================================
  // MODULE A: 台語朗讀比賽題庫 & 自訂文章標音
  // ==========================================================================
  const rdState = {
    initialized: false,
    subMode: 'bank', // 'bank' | 'custom'
    filtered: [],
    activeId: null,
    displayMode: 'ruby-tl',
    customMode: 'ruby-tl',
    fontSize: 19,
    overrides: {},
    savedAudioIds: new Set(),
    activeObjectUrl: null,
    activeOfficialIdx: 0,
    ytExpanded: false,
    loopA: null,
    loopB: null,
    // 4-min competition stopwatch
    timerRunning: false,
    timerSec: 0,
    timerId: null,
    bell3Fired: false,
    bell4Fired: false,
  };

  function getReadingList() {
    return (global.TAIGI_DATA && global.TAIGI_DATA.reading) || [];
  }

  function populateReadingFilters() {
    const list = getReadingList();
    const years = Array.from(new Set(list.map(a => a.year))).sort((a, b) => b - a);
    const selYear = $('rdYearFilter');
    if (selYear) {
      selYear.innerHTML = `<option value="all">全部年份（${list.length} 篇）</option>` +
        years.map(y => {
          const cnt = list.filter(a => a.year === y).length;
          return `<option value="${y}">${y} 年全國賽（${cnt} 篇）</option>`;
        }).join('');
    }
  }

  function filterReadingList() {
    const list = getReadingList();
    const grp = $('rdGroupFilter').value;
    const yr = $('rdYearFilter').value;
    const onlyAudio = $('chkRdOnlyAudio').checked;
    const q = ($('rdSearch').value || '').trim().toLowerCase();
    const urls = getSavedAudioUrls();

    rdState.filtered = list.filter(a => {
      if (grp !== 'all') {
        if (grp === '教師社會') {
          if (a.group === '國中學生組') return false;
        } else if (a.group !== grp) {
          return false;
        }
      }
      if (yr !== 'all' && String(a.year) !== yr) return false;
      if (onlyAudio) {
        const hasBuiltin = (a.audioSources && a.audioSources.length > 0) || Boolean(a.youtubeId);
        const hasUser = rdState.savedAudioIds.has(a.id) || Boolean(urls[a.id]);
        if (!hasBuiltin && !hasUser) return false;
      }
      if (q) {
        const hay = `${a.title} ${a.author || ''} ${a.group} ${a.year} ${a.paragraphs.join('')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $('rdListCount').textContent = `顯示 ${rdState.filtered.length} / ${list.length} 篇`;
    renderReadingArticleList();

    if (rdState.filtered.length > 0 && !rdState.filtered.some(a => a.id === rdState.activeId)) {
      selectReadingArticle(rdState.filtered[0].id);
    } else if (rdState.filtered.length === 0) {
      $('rdArticleBody').innerHTML = '<div class="muted" style="padding:24px;text-align:center;">查無符合條件的朗讀篇目，請調整篩選條件。</div>';
    }
  }

  function renderReadingArticleList() {
    const urls = getSavedAudioUrls();
    const wrap = $('rdArticleList');
    if (!rdState.filtered.length) {
      wrap.innerHTML = '<div class="muted" style="padding:16px;text-align:center;">無符合篇目</div>';
      return;
    }
    wrap.innerHTML = rdState.filtered.map(a => {
      const active = a.id === rdState.activeId ? ' active' : '';
      const hasBuiltinMp3 = a.audioSources && a.audioSources.length > 0;
      const hasUser = rdState.savedAudioIds.has(a.id) || Boolean(urls[a.id]);
      const hasYt = Boolean(a.youtubeId);
      const audioIcon = (hasBuiltinMp3 || hasUser) ? ' 🎧' : (hasYt ? ' 📺' : '');
      const grpCls = a.group === '國中學生組' ? 'tag-teal' : 'tag-gold';
      return `
        <button type="button" class="rd-item${active}" data-rd-id="${esc(a.id)}">
          <div class="rd-item-top">
            <span class="tag ${grpCls}">${a.year}年・${esc(a.group)}</span>
            <span class="muted" style="font-size:12px;">第 ${esc(a.no)} 篇${audioIcon}</span>
          </div>
          <div class="rd-item-title han-text">${esc(a.title)}</div>
          ${a.author ? `<div class="rd-item-author">作者：${esc(a.author)}</div>` : ''}
        </button>
      `;
    }).join('');
  }

  function getActiveReadingArticle() {
    return getReadingList().find(a => a.id === rdState.activeId) || null;
  }

  async function selectReadingArticle(id) {
    rdState.activeId = id;
    rdState.activeOfficialIdx = 0;
    rdState.ytExpanded = false;
    renderReadingArticleList();
    renderActiveReadingArticle();
    await loadAudioForArticle(id);
  }

  function renderActiveReadingArticle() {
    const a = getActiveReadingArticle();
    if (!a) return;

    const chars = countHanChars(a.paragraphs);
    const estMin = (chars / 185).toFixed(1);
    $('rdTitle').textContent = `${a.no}. ${a.title}`;
    const titleRom = rdState.displayMode === 'ruby-poj' || rdState.displayMode === 'pure-poj'
      ? Tailo.textToRomanString(a.title, 'poj')
      : Tailo.textToRomanString(a.title, 'tl');
    $('rdTitleRom').innerHTML = Tailo.romanHTML(titleRom);

    $('rdMetaBadges').innerHTML = `
      <span class="tag tag-red">${a.year} 年全國語文競賽</span>
      <span class="tag tag-teal">${esc(a.group)}</span>
      ${a.author ? `<span class="tag">作者：${esc(a.author)}</span>` : ''}
      <span class="tag">約 ${chars} 字（朗讀約 ${estMin} 分鐘）</span>
    `;

    const notesEl = $('rdNotesBox');
    if (a.notes) {
      notesEl.textContent = `📌 官方原文註記：${a.notes}`;
      notesEl.classList.remove('hidden');
    } else {
      notesEl.classList.add('hidden');
    }

    // External audio & video links (direct per-article / per-year URLs!)
    const ytLink = $('rdLinkYouTube');
    if (a.youtubeId) {
      ytLink.href = `https://www.youtube.com/watch?v=${encodeURIComponent(a.youtubeId)}`;
      ytLink.textContent = '▶️ 開啟此篇 YouTube 影片';
      $('btnRdToggleYt').classList.remove('hidden');
      $('btnRdToggleYt').textContent = rdState.ytExpanded ? '📺 收合示範影片' : '📺 站內展開示範影片';
    } else {
      const ytQuery = `${a.year}年 全國語文競賽 台語朗讀 ${a.title}`;
      ytLink.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(ytQuery)}`;
      ytLink.textContent = '▶️ 搜 YouTube 朗讀';
      $('btnRdToggleYt').classList.add('hidden');
    }
    const ytWrap = $('rdYtEmbedWrap');
    if (a.youtubeId && rdState.ytExpanded) {
      ytWrap.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(a.youtubeId)}" title="${esc(a.title)} 示範朗讀" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
      ytWrap.classList.remove('hidden');
    } else {
      ytWrap.innerHTML = '';
      ytWrap.classList.add('hidden');
    }

    $('rdLinkJenpin').href = a.jenpinUrl || 'https://jen-pin.com.tw/news.php';
    $('rdLinkJenpin').textContent = `🎧 真平 ${a.year} 年音檔頁`;
    $('rdLinkKnsh').href = a.knshUrl || 'https://han-tsi5.knsh.com.tw/competition.html';
    $('rdLinkSource').href = a.sourceUrl || 'https://language115.eduweb.tw/';
    $('rdAudioHintText').textContent = a.audioHint || '可點右側搜尋 YouTube 示範，或拖曳匯入本機 MP3 音檔搭配練習。';

    // Render paragraphs
    const body = $('rdArticleBody');
    body.style.setProperty('--rd-font', `${rdState.fontSize}px`);
    body.innerHTML = a.paragraphs.map((p, idx) =>
      renderParagraphHTML(p, rdState.displayMode, rdState.overrides, a.id, idx)
    ).join('');

    $('rdWordInspector').classList.add('hidden');
  }

  // ---------- Audio Player & A-B Loop ----------
  function clearLoopAB() {
    rdState.loopA = null;
    rdState.loopB = null;
    updateABStatus();
  }

  function updateABStatus() {
    const el = $('rdABStatus');
    if (!el) return;
    if (rdState.loopA == null && rdState.loopB == null) {
      el.textContent = '未設定 A-B 重複區間';
    } else if (rdState.loopA != null && rdState.loopB == null) {
      el.textContent = `起點 A = ${fmtMMSS(rdState.loopA)}（請再按設定 B）`;
    } else {
      el.textContent = `🔁 循環區間：${fmtMMSS(rdState.loopA)} → ${fmtMMSS(rdState.loopB)}`;
    }
  }

  async function loadAudioForArticle(articleId) {
    const a = getReadingList().find(x => x.id === articleId);
    const player = $('rdAudioPlayer');
    clearLoopAB();
    if (rdState.activeObjectUrl) {
      URL.revokeObjectURL(rdState.activeObjectUrl);
      rdState.activeObjectUrl = null;
    }

    const localRec = await getLocalAudio(articleId);
    const urls = getSavedAudioUrls();
    const savedUrl = urls[articleId] || '';
    const officialSources = (a && a.audioSources) || [];
    const srcWrap = $('rdOfficialSources');
    const dlBtn = $('rdDirectDownload');

    $('rdAudioUrlInput').value = savedUrl;

    // Render official source pills if available
    if (officialSources.length > 0 && !localRec && !savedUrl) {
      const idx = Math.min(rdState.activeOfficialIdx, officialSources.length - 1);
      const activeSrc = officialSources[idx];
      srcWrap.innerHTML = `<span class="muted" style="font-size:13px;">內建直連音檔來源：</span>` +
        officialSources.map((s, i) =>
          `<button type="button" class="pill${i === idx ? ' active' : ''}" data-official-src="${i}" style="padding:3px 11px; font-size:12.5px;">🎧 ${esc(s.label)}</button>`
        ).join('');
      srcWrap.classList.remove('hidden');

      player.src = activeSrc.url;
      dlBtn.href = activeSrc.url;
      dlBtn.classList.remove('hidden');
      $('rdAudioStatus').innerHTML = `🎧 已自動載入 <strong>${esc(activeSrc.label)}</strong> 直連 MP3，直接按下播放即可跟讀與設定 A-B 循環！`;
      $('rdAudioControlsWrap').classList.remove('hidden');
      $('btnRdRemoveAudio').classList.add('hidden');
      return;
    }

    srcWrap.classList.add('hidden');
    srcWrap.innerHTML = '';

    if (localRec && localRec.blob) {
      rdState.activeObjectUrl = URL.createObjectURL(localRec.blob);
      player.src = rdState.activeObjectUrl;
      dlBtn.classList.add('hidden');
      $('rdAudioStatus').innerHTML = `✅ 已載入本機保存音檔：<strong>${esc(localRec.name)}</strong>（重新整理網頁仍會保留）`;
      $('rdAudioControlsWrap').classList.remove('hidden');
      $('btnRdRemoveAudio').classList.remove('hidden');
    } else if (savedUrl) {
      player.src = savedUrl;
      dlBtn.href = savedUrl;
      dlBtn.classList.remove('hidden');
      $('rdAudioStatus').innerHTML = `🌐 已載入自訂線上音檔連結`;
      $('rdAudioControlsWrap').classList.remove('hidden');
      $('btnRdRemoveAudio').classList.remove('hidden');
    } else {
      player.removeAttribute('src');
      player.load();
      dlBtn.classList.add('hidden');
      if (a && a.youtubeId) {
        $('rdAudioStatus').innerHTML = '📺 本篇已內建 YouTube 示範朗讀影片！請點上方「<strong>📺 站內展開示範影片</strong>」直接聆聽，或於下方匯入本機 MP3。';
      } else {
        $('rdAudioStatus').textContent = '此篇暫無公開直連 MP3，可點上方「▶️ 搜 YouTube 朗讀」或展開下方匯入本機 MP3/M4A 音檔。';
      }
      $('rdAudioControlsWrap').classList.add('hidden');
      $('btnRdRemoveAudio').classList.add('hidden');
    }
  }

  // ---------- Reading 4-Minute Competition Timer ----------
  function resetReadingTimer() {
    clearInterval(rdState.timerId);
    rdState.timerRunning = false;
    rdState.timerSec = 0;
    rdState.bell3Fired = false;
    rdState.bell4Fired = false;
    $('rdTimerDisplay').textContent = '00:00 / 04:00';
    $('rdTimerBox').classList.remove('low');
    $('btnRdTimerStart').textContent = '▶ 開始計時';
  }

  function toggleReadingTimer() {
    if (rdState.timerRunning) {
      clearInterval(rdState.timerId);
      rdState.timerRunning = false;
      $('btnRdTimerStart').textContent = '▶ 繼續計時';
      return;
    }
    rdState.timerRunning = true;
    $('btnRdTimerStart').textContent = '⏸ 暫停';
    rdState.timerId = setInterval(() => {
      rdState.timerSec++;
      $('rdTimerDisplay').textContent = `${fmtMMSS(rdState.timerSec)} / 04:00`;
      if (rdState.timerSec === 180 && !rdState.bell3Fired) {
        rdState.bell3Fired = true;
        playBell('short');
        toast('🔔 已滿 3 分鐘（一短聲響鈴提示）');
      }
      if (rdState.timerSec >= 240) {
        $('rdTimerBox').classList.add('low');
        if (!rdState.bell4Fired) {
          rdState.bell4Fired = true;
          playBell('long');
          toast('🔔 已滿 4 分鐘（一長聲，朗讀時間到！）');
        }
      }
    }, 1000);
  }

  // ---------- Custom Text Auto-Romanizer ----------
  function renderCustomRomanizer() {
    const raw = ($('rdCustomInput').value || '').trim();
    const out = $('rdCustomOutput');
    if (!raw) {
      out.innerHTML = '<div class="muted" style="padding:18px;text-align:center;">請於上方輸入或貼上任意台語漢字文章，系統將使用內建 24,565 筆教育部辭典即時生成臺羅／教羅拼音。</div>';
      $('rdCustomWordInspector').classList.add('hidden');
      return;
    }
    const paras = raw.split(/\n+/).map(x => x.trim()).filter(Boolean);
    out.style.setProperty('--rd-font', `${rdState.fontSize}px`);
    out.innerHTML = paras.map((p, idx) =>
      renderParagraphHTML(p, rdState.customMode, rdState.overrides, 'custom', idx)
    ).join('');
  }

  async function initReadingView() {
    if (rdState.initialized) return;
    rdState.initialized = true;

    rdState.savedAudioIds = await listSavedAudioIds();
    populateReadingFilters();
    filterReadingList();

    // Sub-mode switcher (Bank vs Custom Romanizer)
    $('rdSubTabs').addEventListener('click', e => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      rdState.subMode = btn.dataset.rdSub;
      $('rdSubTabs').querySelectorAll('.pill').forEach(p => p.classList.toggle('active', p === btn));
      $('rdBankPanel').classList.toggle('hidden', rdState.subMode !== 'bank');
      $('rdCustomPanel').classList.toggle('hidden', rdState.subMode !== 'custom');
      if (rdState.subMode === 'custom') renderCustomRomanizer();
    });

    // Filters
    $('rdGroupFilter').addEventListener('change', filterReadingList);
    $('rdYearFilter').addEventListener('change', filterReadingList);
    $('chkRdOnlyAudio').addEventListener('change', filterReadingList);

    // Official audio source switcher & inline YouTube toggle
    $('rdOfficialSources').addEventListener('click', e => {
      const btn = e.target.closest('[data-official-src]');
      if (!btn || !rdState.activeId) return;
      rdState.activeOfficialIdx = parseInt(btn.dataset.officialSrc, 10) || 0;
      loadAudioForArticle(rdState.activeId);
    });
    $('btnRdToggleYt').addEventListener('click', () => {
      rdState.ytExpanded = !rdState.ytExpanded;
      renderActiveReadingArticle();
    });
    let searchT = null;
    $('rdSearch').addEventListener('input', () => {
      clearTimeout(searchT);
      searchT = setTimeout(filterReadingList, 160);
    });

    // Article selection
    $('rdArticleList').addEventListener('click', e => {
      const item = e.target.closest('[data-rd-id]');
      if (!item) return;
      selectReadingArticle(item.dataset.rdId);
    });

    // Display mode pills (TL / POJ / Han / Pure TL / Pure POJ)
    $('rdDisplayMode').addEventListener('change', e => {
      rdState.displayMode = e.target.value;
      renderActiveReadingArticle();
    });

    $('btnRdFontDown').addEventListener('click', () => {
      rdState.fontSize = Math.max(15, rdState.fontSize - 2);
      $('rdArticleBody').style.setProperty('--rd-font', `${rdState.fontSize}px`);
    });
    $('btnRdFontUp').addEventListener('click', () => {
      rdState.fontSize = Math.min(28, rdState.fontSize + 2);
      $('rdArticleBody').style.setProperty('--rd-font', `${rdState.fontSize}px`);
    });

    // Copy romanization
    $('btnRdCopyRom').addEventListener('click', () => {
      const a = getActiveReadingArticle();
      if (!a) return;
      const sys = (rdState.displayMode === 'ruby-poj' || rdState.displayMode === 'pure-poj') ? 'poj' : 'tl';
      const label = sys === 'poj' ? '教羅 (POJ)' : '臺羅 (TL)';
      const lines = [
        `${a.title}（${Tailo.textToRomanString(a.title, sys)}）`,
        '',
        ...a.paragraphs.map(p => `${p}\n${Tailo.textToRomanString(p, sys)}`),
      ].join('\n\n');
      navigator.clipboard?.writeText(lines).then(
        () => toast(`✅ 已複製本文漢字與${label}對照！`),
        () => toast('無法存取剪貼簿，請手動選取複製。')
      );
    });

    // Click Ruby word to inspect MOE dict & switch alternate readings
    $('rdArticleBody').addEventListener('click', e => {
      const tok = e.target.closest('.ruby-tok');
      if (!tok) return;
      $('rdArticleBody').querySelectorAll('.ruby-tok.selected').forEach(x => x.classList.remove('selected'));
      tok.classList.add('selected');
      renderWordInspector($('rdWordInspector'), tok, rdState.displayMode, (tokKey, word, newTL) => {
        rdState.overrides[tokKey] = newTL;
        renderActiveReadingArticle();
        toast(`已將「${word}」切換為 ${rdState.displayMode === 'ruby-poj' ? Tailo.tlToPoj(newTL) : newTL}`);
      });
    });

    // Reading timer
    $('btnRdTimerStart').addEventListener('click', toggleReadingTimer);
    $('btnRdTimerReset').addEventListener('click', resetReadingTimer);

    // Local Audio upload & drag/drop
    const handleFile = async file => {
      const a = getActiveReadingArticle();
      if (!a || !file) return;
      const ok = await saveLocalAudio(a.id, file);
      if (ok) {
        rdState.savedAudioIds.add(a.id);
        renderReadingArticleList();
        await loadAudioForArticle(a.id);
        toast(`🔊 已儲存音檔「${file.name}」至本機瀏覽器！`);
      } else {
        toast('瀏覽器不支援本機音檔儲存。');
      }
    };

    $('rdAudioFile').addEventListener('change', e => {
      const f = e.target.files[0];
      if (f) handleFile(f);
      e.target.value = '';
    });

    const dropEl = $('rdAudioDrop');
    ['dragenter', 'dragover'].forEach(ev => dropEl.addEventListener(ev, e => {
      e.preventDefault();
      dropEl.classList.add('dragover');
    }));
    ['dragleave', 'drop'].forEach(ev => dropEl.addEventListener(ev, e => {
      e.preventDefault();
      dropEl.classList.remove('dragover');
    }));
    dropEl.addEventListener('drop', e => {
      const f = e.dataTransfer?.files?.[0];
      if (f) handleFile(f);
    });

    // Load online MP3 URL
    $('btnRdLoadUrl').addEventListener('click', async () => {
      const a = getActiveReadingArticle();
      const url = ($('rdAudioUrlInput').value || '').trim();
      if (!a || !url) { toast('請貼上有效的線上音檔網址（MP3 / M4A / OGG）'); return; }
      await deleteLocalAudio(a.id);
      rdState.savedAudioIds.delete(a.id);
      saveAudioUrl(a.id, url);
      renderReadingArticleList();
      await loadAudioForArticle(a.id);
      toast('🌐 已套用線上音檔連結！');
    });

    $('btnRdRemoveAudio').addEventListener('click', async () => {
      const a = getActiveReadingArticle();
      if (!a) return;
      await deleteLocalAudio(a.id);
      rdState.savedAudioIds.delete(a.id);
      saveAudioUrl(a.id, '');
      renderReadingArticleList();
      await loadAudioForArticle(a.id);
      toast('已移除此篇綁定音檔');
    });

    // Playback speed & A-B loop
    const player = $('rdAudioPlayer');
    $('rdSpeedGroup').addEventListener('click', e => {
      const btn = e.target.closest('[data-speed]');
      if (!btn) return;
      const spd = parseFloat(btn.dataset.speed);
      player.playbackRate = spd;
      $('rdSpeedGroup').querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('active', b === btn));
    });
    $('btnRdBack5').addEventListener('click', () => { player.currentTime = Math.max(0, player.currentTime - 5); });
    $('btnRdFwd5').addEventListener('click', () => { player.currentTime = Math.min(player.duration || 9999, player.currentTime + 5); });
    $('btnRdSetA').addEventListener('click', () => { rdState.loopA = player.currentTime; updateABStatus(); });
    $('btnRdSetB').addEventListener('click', () => {
      if (rdState.loopA == null) { toast('請先設定起點 A'); return; }
      if (player.currentTime <= rdState.loopA + 0.3) { toast('終點 B 必須晚於起點 A'); return; }
      rdState.loopB = player.currentTime;
      updateABStatus();
      player.currentTime = rdState.loopA;
      player.play().catch(() => {});
    });
    $('btnRdClearAB').addEventListener('click', clearLoopAB);
    player.addEventListener('timeupdate', () => {
      if (rdState.loopA != null && rdState.loopB != null && player.currentTime >= rdState.loopB) {
        player.currentTime = rdState.loopA;
      }
    });

    // Custom Romanizer bindings
    $('rdCustomMode').addEventListener('change', e => {
      rdState.customMode = e.target.value;
      renderCustomRomanizer();
    });
    let customT = null;
    $('rdCustomInput').addEventListener('input', () => {
      clearTimeout(customT);
      customT = setTimeout(renderCustomRomanizer, 220);
    });
    $('btnRdCustomRun').addEventListener('click', renderCustomRomanizer);
    $('btnRdCustomSample').addEventListener('click', () => {
      $('rdCustomInput').value = '臺灣是一塊媠閣溫暖的土地，逐家佇遮做伙打拚、互相照顧。\n只要咱用心學台語、大聲講台語，母語就會一代一代傳承落去！';
      renderCustomRomanizer();
    });
    $('btnRdCustomCopyTL').addEventListener('click', () => {
      const txt = ($('rdCustomInput').value || '').trim();
      if (!txt) return;
      const rom = txt.split(/\n+/).map(p => Tailo.textToRomanString(p, 'tl')).join('\n');
      navigator.clipboard?.writeText(rom).then(() => toast('✅ 已複製臺羅拼音 (TL)！'));
    });
    $('btnRdCustomCopyPOJ').addEventListener('click', () => {
      const txt = ($('rdCustomInput').value || '').trim();
      if (!txt) return;
      const rom = txt.split(/\n+/).map(p => Tailo.textToRomanString(p, 'poj')).join('\n');
      navigator.clipboard?.writeText(rom).then(() => toast('✅ 已複製教羅／白話字 (POJ)！'));
    });
    $('rdCustomOutput').addEventListener('click', e => {
      const tok = e.target.closest('.ruby-tok');
      if (!tok) return;
      renderWordInspector($('rdCustomWordInspector'), tok, rdState.customMode, (tokKey, word, newTL) => {
        rdState.overrides[tokKey] = newTL;
        renderCustomRomanizer();
      });
    });
  }

  // ==========================================================================
  // MODULE B: 新版台語情境式演說（題庫＋自動生題＋段落架構＋模擬演說稿＋計時）
  // ==========================================================================
  const SCRATCH_KEY = 'taigi_speech_scratch_v1';
  const spState = {
    initialized: false,
    generatedList: [], // session-generated / custom prompts
    activePrompt: null,
    romMode: 'han', // 'han' | 'ruby-tl' | 'ruby-poj'
    overrides: {},
    // Timer
    timerPreset: 'speech_jh', // prep_jh (480s), prep_ad (1920s), speech_jh (120-180s), speech_ad (180-240s), qa (120s)
    timerRunning: false,
    timerSec: 0,
    timerId: null,
    bellWarnFired: false,
    bellEndFired: false,
  };

  function getAllSpeechPrompts() {
    const base = (global.TAIGI_DATA && global.TAIGI_DATA.speechBank) || [];
    return [...spState.generatedList, ...base];
  }

  function populateSpeechCategories() {
    const all = getAllSpeechPrompts();
    const cats = Array.from(new Set([
      ...all.map(x => x.category),
      ...(global.SpeechGenerator ? global.SpeechGenerator.CATEGORIES : []),
    ]));
    const optHtml = '<option value="all">全部主題分類</option>' +
      cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    $('spCatFilter').innerHTML = optHtml;
    $('spCustomCat').innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  }

  function refreshSpeechPromptSelect() {
    const grp = $('spGroupFilter').value;
    const cat = $('spCatFilter').value;
    const all = getAllSpeechPrompts();
    const filtered = all.filter(p => {
      if (grp !== 'all' && p.group !== grp) return false;
      if (cat !== 'all' && p.category !== cat) return false;
      return true;
    });

    const sel = $('spPromptSelect');
    if (!filtered.length) {
      sel.innerHTML = '<option value="">（無符合題目，可按右側自動生題）</option>';
      return;
    }

    sel.innerHTML = filtered.map(p => {
      const prefix = p.isGenerated ? '🎲 ' : '';
      return `<option value="${esc(p.id)}">${prefix}[${esc(p.group)}・${esc(p.category)}] ${esc(p.title)}（${esc(p.mandarin)}）</option>`;
    }).join('');

    if (spState.activePrompt && filtered.some(p => p.id === spState.activePrompt.id)) {
      sel.value = spState.activePrompt.id;
    } else {
      spState.activePrompt = filtered[0];
      sel.value = filtered[0].id;
    }
    renderActiveSpeechPrompt();
  }

  function loadScratchpad(promptId) {
    try {
      const map = JSON.parse(localStorage.getItem(SCRATCH_KEY) || '{}');
      return map[promptId] || '';
    } catch (e) { return ''; }
  }

  function saveScratchpad(promptId, val) {
    try {
      const map = JSON.parse(localStorage.getItem(SCRATCH_KEY) || '{}');
      map[promptId] = val;
      localStorage.setItem(SCRATCH_KEY, JSON.stringify(map));
    } catch (e) { /* ignore */ }
  }

  function renderActiveSpeechPrompt() {
    const p = spState.activePrompt;
    if (!p) return;

    const isPoj = spState.romMode === 'ruby-poj';
    const titleRom = isPoj ? Tailo.tlToPoj(p.titleTL || Tailo.textToRomanString(p.title, 'tl'))
                           : (p.titleTL || Tailo.textToRomanString(p.title, 'tl'));
    const romBadge = isPoj ? '教羅 POJ' : '臺羅 TL';

    // 1. Official-style New-Format Prompt Card
    $('spCardMeta').innerHTML = `
      <span class="tag tag-red">${esc(p.group)}</span>
      <span class="tag tag-teal">${esc(p.category)}</span>
      <span class="tag tag-gold">${esc(p.source)}</span>
    `;
    $('spCardTitle').textContent = p.title;
    $('spCardTitleSub').innerHTML = `<span class="roman-text">${Tailo.romanHTML(titleRom)}</span> <span class="muted">（${romBadge}・華語：${esc(p.mandarin)}）</span>`;
    $('spCardHintHan').innerHTML = renderParagraphHTML(p.hintHan, spState.romMode, spState.overrides, `${p.id}_h`, 0);
    $('spCardHintMandarin').textContent = `華語對照提示：${p.hintMandarin}`;

    // 2. 4-Stage Paragraph Structure
    $('spStructureGrid').innerHTML = (p.structure || []).map((st, idx) => `
      <div class="sp-stage-card">
        <div class="sp-stage-head">
          <strong>${esc(st.stage)}</strong>
          <span class="tag tag-teal">建議 ${esc(st.sec)}</span>
        </div>
        <p class="sp-stage-focus">${esc(st.focus)}</p>
        <div class="sp-stage-kw">🔑 推薦台語關鍵詞：<span>${esc(st.keywords)}</span></div>
      </div>
    `).join('');

    // 3. Complete Simulated Speech Script
    const chars = countHanChars(p.speech);
    const estMin = (chars / 195).toFixed(1);
    $('spScriptStats').textContent = `全稿約 ${chars} 字・以正常語速約 ${estMin} 分鐘（${p.group === '教師／社會組' ? '標準賽限時 3–4 分鐘' : '國中組標準限時 2–3 分鐘'}）`;
    const stageLabels = ['【起・破題開場】', '【承・情境鋪陳】', '【轉・轉折體會】', '【合・昇華收尾】'];

    $('spSpeechScript').innerHTML = (p.speech || []).map((para, idx) => `
      <div class="sp-para-block">
        <div class="sp-para-label">${stageLabels[idx] || `【第 ${idx + 1} 段】`}</div>
        ${renderParagraphHTML(para, spState.romMode, spState.overrides, `${p.id}_s`, idx)}
      </div>
    `).join('');
    $('spWordInspector').classList.add('hidden');

    // 4. Judge Q&A Simulation
    $('spQaList').innerHTML = (p.qaList || []).map((qa, idx) => {
      const qRom = isPoj ? Tailo.textToRomanString(qa.qHan, 'poj') : Tailo.textToRomanString(qa.qHan, 'tl');
      return `
        <details class="sp-qa-card"${idx === 0 ? ' open' : ''}>
          <summary>
            <span class="tag tag-red">評判提問 ${idx + 1}</span>
            <span class="han-text" style="font-weight:700;">${esc(qa.qHan)}</span>
          </summary>
          <div class="sp-qa-body">
            <div class="roman-text muted" style="margin-bottom:4px;">${Tailo.romanHTML(qRom)}</div>
            <div class="muted" style="margin-bottom:8px;">華語：${esc(qa.qMandarin)}</div>
            <div class="sp-qa-tip">💡 <strong>高分應答方向：</strong>${esc(qa.tip)}</div>
          </div>
        </details>
      `;
    }).join('');

    // 5. Load Scratchpad
    $('spScratchpad').value = loadScratchpad(p.id);
  }

  // ---------- Speech Practice Timer ----------
  const SP_TIMER_PRESETS = {
    prep_jh: { label: '國中組 8 分鐘抽題備稿（倒數）', countdown: true, total: 480, warn: 60 },
    prep_ad: { label: '教師／社會組 32 分鐘備稿（倒數）', countdown: true, total: 1920, warn: 180 },
    speech_jh: { label: '國中組演說計時（2:00 一短鈴／3:00 一長鈴）', countdown: false, warn: 120, end: 180 },
    speech_ad: { label: '教師／社會組演說計時（3:00 一短鈴／4:00 一長鈴）', countdown: false, warn: 180, end: 240 },
    qa: { label: '評判委員提問 Q&A 計時（2:00）', countdown: true, total: 120, warn: 20 },
  };

  function resetSpeechTimer() {
    clearInterval(spState.timerId);
    spState.timerRunning = false;
    spState.bellWarnFired = false;
    spState.bellEndFired = false;
    const cfg = SP_TIMER_PRESETS[spState.timerPreset];
    spState.timerSec = cfg.countdown ? cfg.total : 0;
    $('spTimerDisplay').textContent = cfg.countdown
      ? fmtMMSS(spState.timerSec)
      : `${fmtMMSS(0)} / ${fmtMMSS(cfg.end)}`;
    $('spTimerBox').classList.remove('low');
    $('spTimerRuleHint').textContent = cfg.label;
    $('btnSpTimerStart').textContent = '▶ 開始計時';
  }

  function toggleSpeechTimer() {
    const cfg = SP_TIMER_PRESETS[spState.timerPreset];
    if (spState.timerRunning) {
      clearInterval(spState.timerId);
      spState.timerRunning = false;
      $('btnSpTimerStart').textContent = '▶ 繼續計時';
      return;
    }
    spState.timerRunning = true;
    $('btnSpTimerStart').textContent = '⏸ 暫停';

    spState.timerId = setInterval(() => {
      if (cfg.countdown) {
        spState.timerSec = Math.max(0, spState.timerSec - 1);
        $('spTimerDisplay').textContent = fmtMMSS(spState.timerSec);
        if (spState.timerSec <= cfg.warn && spState.timerSec > 0) {
          $('spTimerBox').classList.add('low');
          if (!spState.bellWarnFired) {
            spState.bellWarnFired = true;
            playBell('short');
          }
        }
        if (spState.timerSec === 0) {
          clearInterval(spState.timerId);
          spState.timerRunning = false;
          $('btnSpTimerStart').textContent = '▶ 重新開始';
          playBell('long');
          toast('🔔 計時結束！');
        }
      } else {
        spState.timerSec++;
        $('spTimerDisplay').textContent = `${fmtMMSS(spState.timerSec)} / ${fmtMMSS(cfg.end)}`;
        if (spState.timerSec === cfg.warn && !spState.bellWarnFired) {
          spState.bellWarnFired = true;
          playBell('short');
          toast(`🔔 已達下限 ${fmtMMSS(cfg.warn)}（一短聲，準備收尾）`);
        }
        if (spState.timerSec >= cfg.end) {
          $('spTimerBox').classList.add('low');
          if (!spState.bellEndFired) {
            spState.bellEndFired = true;
            playBell('long');
            toast(`🔔 已達上限 ${fmtMMSS(cfg.end)}（一長聲，演說時間到！）`);
          }
        }
      }
    }, 1000);
  }

  function initSpeechView() {
    if (spState.initialized) return;
    spState.initialized = true;

    populateSpeechCategories();
    refreshSpeechPromptSelect();
    resetSpeechTimer();

    $('spGroupFilter').addEventListener('change', refreshSpeechPromptSelect);
    $('spCatFilter').addEventListener('change', refreshSpeechPromptSelect);
    $('spPromptSelect').addEventListener('change', e => {
      const hit = getAllSpeechPrompts().find(p => p.id === e.target.value);
      if (hit) {
        spState.activePrompt = hit;
        renderActiveSpeechPrompt();
      }
    });

    // Romanization toggle for Speech View
    $('spRomMode').addEventListener('change', e => {
      spState.romMode = e.target.value;
      renderActiveSpeechPrompt();
    });

    // Auto-generate random new-format prompt
    $('btnSpGenerate').addEventListener('click', () => {
      const grpVal = $('spGroupFilter').value;
      const catVal = $('spCatFilter').value;
      const group = grpVal === 'all' ? '國中學生組' : grpVal;
      const generated = SpeechGenerator.generateRandomPrompt({ group, category: catVal });
      spState.generatedList.unshift(generated);
      spState.activePrompt = generated;
      // Ensure filters allow showing it
      if ($('spCatFilter').value !== 'all' && $('spCatFilter').value !== generated.category) {
        $('spCatFilter').value = 'all';
      }
      refreshSpeechPromptSelect();
      toast(`🎲 已自動生成新版情境題：「${generated.title}」＋完整架構與演說稿！`);
    });

    // Custom topic generator drawer
    $('btnSpToggleCustom').addEventListener('click', () => {
      $('spCustomBox').classList.toggle('hidden');
      if (!$('spCustomBox').classList.contains('hidden')) $('spCustomTitle').focus();
    });

    $('btnSpBuildCustom').addEventListener('click', () => {
      const title = ($('spCustomTitle').value || '').trim();
      if (!title) { toast('請輸入您想練習的情境式演說題目！'); return; }
      const hint = ($('spCustomHint').value || '').trim();
      const group = $('spCustomGroup').value;
      const cat = $('spCustomCat').value;
      const built = SpeechGenerator.generateFromCustom(title, hint, group, cat);
      if (!built) return;
      spState.generatedList.unshift(built);
      spState.activePrompt = built;
      $('spGroupFilter').value = 'all';
      $('spCatFilter').value = 'all';
      refreshSpeechPromptSelect();
      $('spCustomBox').classList.add('hidden');
      toast(`✨ 已為「${title}」生成段落架構與完整模擬演說稿！`);
    });

    // Click Ruby word in Speech prompt or script
    const bindSpeechRubyClick = el => {
      el.addEventListener('click', e => {
        const tok = e.target.closest('.ruby-tok');
        if (!tok) return;
        renderWordInspector($('spWordInspector'), tok, spState.romMode, (tokKey, word, newTL) => {
          spState.overrides[tokKey] = newTL;
          renderActiveSpeechPrompt();
          toast(`已將「${word}」切換為 ${spState.romMode === 'ruby-poj' ? Tailo.tlToPoj(newTL) : newTL}`);
        });
      });
    };
    bindSpeechRubyClick($('spCardHintHan'));
    bindSpeechRubyClick($('spSpeechScript'));

    // Copy script buttons
    $('btnSpCopyHan').addEventListener('click', () => {
      const p = spState.activePrompt;
      if (!p) return;
      const txt = `【${p.title}（${p.mandarin}）】\n情境提示：${p.hintHan}\n\n` + p.speech.join('\n\n');
      navigator.clipboard?.writeText(txt).then(() => toast('✅ 已複製完整台語漢字演說稿！'));
    });

    $('btnSpCopyRom').addEventListener('click', () => {
      const p = spState.activePrompt;
      if (!p) return;
      const sys = spState.romMode === 'ruby-poj' ? 'poj' : 'tl';
      const label = sys === 'poj' ? '教羅 (POJ)' : '臺羅 (TL)';
      const txt = [
        `${p.title}（${Tailo.textToRomanString(p.title, sys)}）`,
        '',
        ...p.speech.map(para => `${para}\n${Tailo.textToRomanString(para, sys)}`),
      ].join('\n\n');
      navigator.clipboard?.writeText(txt).then(() => toast(`✅ 已複製完整演說稿＋${label}對照！`));
    });

    // Speech timer
    $('spTimerPreset').addEventListener('change', e => {
      spState.timerPreset = e.target.value;
      resetSpeechTimer();
    });
    $('btnSpTimerStart').addEventListener('click', toggleSpeechTimer);
    $('btnSpTimerReset').addEventListener('click', resetSpeechTimer);

    // Scratchpad autosave
    let scT = null;
    $('spScratchpad').addEventListener('input', () => {
      clearTimeout(scT);
      scT = setTimeout(() => {
        if (spState.activePrompt) {
          saveScratchpad(spState.activePrompt.id, $('spScratchpad').value);
        }
      }, 250);
    });
  }

  // ---------- Public Entry Point ----------
  global.ReadingSpeech = {
    onShow(viewName, opts) {
      if (viewName === 'reading') {
        initReadingView().then(() => {
          if (!opts) return;
          if (opts.subMode === 'custom') {
            $('rdSubTabs').querySelector('[data-rd-sub="custom"]')?.click();
            return;
          }
          $('rdSubTabs').querySelector('[data-rd-sub="bank"]')?.click();
          if (opts.group === '國中學生組') $('rdGroupFilter').value = '國中學生組';
          else if (opts.group === '教師組' || opts.group === '社會組') $('rdGroupFilter').value = '教師社會';
          if (typeof opts.onlyAudio === 'boolean') $('chkRdOnlyAudio').checked = opts.onlyAudio;
          filterReadingList();
        });
      }
      if (viewName === 'speech') {
        initSpeechView();
        if (!opts) return;
        if (opts.group === '國中學生組') $('spGroupFilter').value = '國中學生組';
        else if (opts.group === '教師組' || opts.group === '社會組') $('spGroupFilter').value = '教師／社會組';
        refreshSpeechPromptSelect();
        if (opts.autoGen) {
          $('btnSpGenerate').click();
        } else if (opts.openCustom) {
          $('spCustomBox').classList.remove('hidden');
          $('spCustomTitle').focus();
        }
      }
    },
  };
})(window);
