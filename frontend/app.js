(function () {
  'use strict';

  var CHAPTER_COUNT = 7;
  var LAST_INDEX = CHAPTER_COUNT - 1;
  var DURATIONS = [3600, 8000, 8000, 6500, 7000, 8500, 0];
  var CHAPTER_NAMES = ['开场', '藏书', '读书', '分享', '用户', '喜好', '结尾'];
  var LEVEL_NAMES = ['起步阶段', '学富五车', '汗牛充栋', '浩如烟海', '海纳百川'];
  var reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);

  function $(id) {
    return document.getElementById(id);
  }

  var stage = $('stage');
  var chaptersEl = $('chapters');
  var controlsEl = $('controls');
  var dotsEl = $('dots');
  var prevBtn = $('prev-btn');
  var nextBtn = $('next-btn');
  var playBtn = $('play-btn');
  var progressBar = $('chapter-progress-bar');
  var bgmEl = $('bgm');
  var audioBtn = $('audio-btn');
  var audioWanted = true;
  var chapterEls = Array.prototype.slice.call(document.querySelectorAll('.chapter'));
  var stickerEls = Array.prototype.slice.call(document.querySelectorAll('.sticker-slot'));
  var dotEls = [];

  var state = {
    data: null,
    current: 0,
    playing: false,
    pausedByUser: false,
    remaining: 0,
    duration: 0,
    lastTs: 0,
    rafId: 0,
    suspended: false,
    introTimers: [],
    countRafs: [],
  };

  function fmtInt(n) {
    var value = Math.round(Number(n) || 0);
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function durationShort(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    if (sec === 0) return '0 分钟';
    if (sec < 60) return sec + ' 秒';
    if (sec < 3600) return Math.round(sec / 60) + ' 分钟';
    if (sec < 86400) {
      var h = Math.floor(sec / 3600);
      var m = Math.round((sec % 3600) / 60);
      if (m === 60) {
        h += 1;
        m = 0;
      }
      return m > 0 ? h + ' 小时 ' + m + ' 分' : h + ' 小时';
    }
    var d = Math.floor(sec / 86400);
    var rh = Math.round((sec % 86400) / 3600);
    if (rh === 24) {
      d += 1;
      rh = 0;
    }
    return rh > 0 ? d + ' 天 ' + rh + ' 小时' : d + ' 天';
  }

  function readingHero(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    if (sec < 3600) return { value: Math.round(sec / 60), unit: '分钟' };
    return { value: Math.floor(sec / 3600), unit: '小时' };
  }

  function monthDayLabel(dateStr) {
    var parts = String(dateStr || '').split('-');
    if (parts.length !== 3) return String(dateStr || '');
    return parseInt(parts[1], 10) + ' 月 ' + parseInt(parts[2], 10) + ' 日';
  }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function setCountTarget(id, value) {
    var el = $(id);
    if (!el) return;
    el.dataset.count = String(Math.round(Number(value) || 0));
    el.textContent = '0';
  }

  function setImageOrFallback(container, url, fallbackText) {
    if (!container) return;
    container.textContent = '';
    var text = String(fallbackText || '').trim().charAt(0) || '—';
    if (!url) {
      container.textContent = text;
      return;
    }
    var img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.src = url;
    img.onerror = function () {
      img.remove();
      container.textContent = text;
    };
    container.appendChild(img);
  }

  function buildChart(container, values, options) {
    if (!container) return;
    options = options || {};
    container.textContent = '';
    var list = Array.isArray(values) ? values.slice(0, 12) : [];
    while (list.length < 12) list.push(0);
    var maxVal = 0;
    list.forEach(function (v) {
      if (v > maxVal) maxVal = v;
    });
    var peak = options.peakIndex || null;
    var bars = document.createElement('div');
    bars.className = 'chart-bars';
    var labels = document.createElement('div');
    labels.className = 'chart-labels';
    var labelMonths = { 1: 1, 4: 1, 7: 1, 10: 1 };
    if (peak) labelMonths[peak] = 1;

    list.forEach(function (value, idx) {
      var ratio = maxVal > 0 ? value / maxVal : 0;
      var col = document.createElement('div');
      col.className = 'bar-col';
      var fill = document.createElement('span');
      fill.className = 'bar-fill' + (peak === idx + 1 ? ' is-peak' : '');
      fill.style.setProperty('--v', ratio.toFixed(4));
      fill.style.setProperty('--i', String(idx));
      col.appendChild(fill);
      if (peak === idx + 1) {
        var peakVal = document.createElement('span');
        peakVal.className = 'bar-peak-val';
        peakVal.style.setProperty('--v', ratio.toFixed(4));
        peakVal.textContent = options.formatValue ? options.formatValue(value) : fmtInt(value);
        col.appendChild(peakVal);
      }
      bars.appendChild(col);

      var label = document.createElement('span');
      label.textContent = labelMonths[idx + 1] ? String(idx + 1) : '';
      if (peak === idx + 1) label.className = 'is-peak';
      labels.appendChild(label);
    });

    container.appendChild(bars);
    container.appendChild(labels);
  }

  function buildLevelBar(levelIndex) {
    var bar = $('level-bar');
    if (!bar) return;
    bar.textContent = '';
    LEVEL_NAMES.forEach(function (name, idx) {
      var step = document.createElement('div');
      step.className = 'level-step' + (idx === levelIndex ? ' is-current' : '');
      var barEl = document.createElement('i');
      var text = document.createElement('span');
      text.textContent = name;
      step.appendChild(barEl);
      step.appendChild(text);
      bar.appendChild(step);
    });
  }

  function render(data) {
    var books = data.books || {};
    var reading = data.reading || {};
    var sharing = data.sharing || {};
    var users = data.users || {};
    var favorites = data.favorites || {};
    var level = books.level || { index: 0, name: LEVEL_NAMES[0], min: 0, max: 1000 };

    setCountTarget('books-total', books.total);
    setText('books-added-note', '今年入库 ' + fmtInt(books.added_this_year) + ' 本');
    setText('books-peak', books.peak_month ? books.peak_month + ' 月 · ' + fmtInt(books.peak_month_count) + ' 本' : '—');
    setText('books-level', level.name || '—');
    buildChart($('books-chart'), books.monthly_added || [], {
      peakIndex: books.peak_month || null,
      formatValue: function (v) {
        return fmtInt(v);
      },
    });
    buildLevelBar(level.index || 0);
    if (level.index === 0) {
      setText('level-range', '1000 本以内');
    } else if (level.index >= LEVEL_NAMES.length - 1 || level.max === null) {
      setText('level-range', fmtInt(level.min || 50001) + ' 本以上');
    } else {
      setText('level-range', fmtInt(level.min) + '–' + fmtInt(level.max) + ' 本');
    }
    var physicalLine = $('physical-line');
    if (books.physical) {
      physicalLine.hidden = false;
      physicalLine.textContent = '实体书 ' + fmtInt(books.physical.total_copies) + ' 册 · 今年新增 ' + fmtInt(books.physical.added_copies_this_year) + ' 册';
    } else {
      physicalLine.hidden = true;
    }

    var hero = readingHero(reading.year_seconds);
    setCountTarget('reading-year-value', hero.value);
    setText('reading-year-unit', hero.unit);
    setText('reading-total-note', '累计阅读 ' + durationShort(reading.total_seconds));
    setText(
      'reading-peak-month',
      reading.peak_month ? reading.peak_month + ' 月 · ' + durationShort(reading.peak_month_seconds) : '—'
    );
    setText(
      'reading-peak-day',
      reading.peak_day ? monthDayLabel(reading.peak_day) + ' · ' + durationShort(reading.peak_day_seconds) : '—'
    );
    var readingChart = $('reading-chart');
    var readingEmpty = $('reading-chart-empty');
    if ((reading.year_seconds || 0) > 0) {
      readingChart.hidden = false;
      readingEmpty.hidden = true;
      buildChart(readingChart, reading.monthly_seconds || [], {
        peakIndex: reading.peak_month || null,
        formatValue: function (v) {
          return durationShort(v);
        },
      });
    } else {
      readingChart.hidden = true;
      readingEmpty.hidden = false;
    }

    setCountTarget('share-downloads', sharing.year_downloads);
    setCountTarget('share-shares', sharing.year_shares);

    setCountTarget('users-total', users.total);
    setText('users-note', '2026 年，大家一起读了 ' + durationShort(reading.year_seconds));

    var topReader = users.top_reader;
    if (topReader) {
      setImageOrFallback($('top-reader-avatar'), topReader.avatar, topReader.name);
      setText('top-reader-name', topReader.name || '匿名读者');
      setText('top-reader-stat', durationShort(topReader.seconds));
    } else {
      setImageOrFallback($('top-reader-avatar'), '', '—');
      setText('top-reader-name', '暂无数据');
      setText('top-reader-stat', '今年还没有阅读数据');
    }

    var topDownloader = users.top_downloader;
    if (topDownloader) {
      setImageOrFallback($('top-downloader-avatar'), topDownloader.avatar, topDownloader.name);
      setText('top-downloader-name', topDownloader.name || '匿名读者');
      setText('top-downloader-stat', '下载 ' + fmtInt(topDownloader.downloads) + ' 次');
    } else {
      setImageOrFallback($('top-downloader-avatar'), '', '—');
      setText('top-downloader-name', '暂无数据');
      setText('top-downloader-stat', '今年还没有下载数据');
    }

    if (favorites.top_category) {
      setText('fav-category', favorites.top_category.name);
      setText('fav-category-meta', durationShort(favorites.top_category.seconds));
    } else {
      setText('fav-category', '暂无数据');
      setText('fav-category-meta', '');
    }
    if (favorites.top_tag) {
      setText('fav-tag', favorites.top_tag.name);
      setText('fav-tag-meta', durationShort(favorites.top_tag.seconds));
    } else {
      setText('fav-tag', '暂无数据');
      setText('fav-tag-meta', '');
    }
    if (favorites.top_book) {
      var book = favorites.top_book;
      setImageOrFallback($('fav-book-cover'), book.cover_url, book.title);
      setText('fav-book-title', book.title || '未知书名');
      var authorText = book.authors && book.authors.length ? book.authors.join(' / ') + ' · ' : '';
      setText('fav-book-meta', authorText + '被打开 ' + fmtInt(book.visits) + ' 次');
    } else {
      setImageOrFallback($('fav-book-cover'), '', '—');
      setText('fav-book-title', '暂无数据');
      setText('fav-book-meta', '');
    }

    setText(
      'ending-summary',
      '全库 ' + fmtInt(books.total) + ' 本藏书，今年新增 ' + fmtInt(books.added_this_year) +
        ' 本；大家一起读了 ' + durationShort(reading.year_seconds) + '，下载 ' + fmtInt(sharing.year_downloads) +
        ' 次，分享了 ' + fmtInt(sharing.year_shares) + ' 次；书库里一共 ' + fmtInt(users.total) + ' 位读者。'
    );
    buildEndingCovers();
    setText('ending-foot', '数据范围：全库所有用户 · 统计截至 ' + (data.generated_at || ''));

    chapterEls.forEach(function (ch) {
      var reveals = ch.querySelectorAll('.reveal');
      Array.prototype.forEach.call(reveals, function (el, idx) {
        el.style.setProperty('--d', String(idx));
      });
    });
  }

  function showState(mode) {
    var loading = $('state-loading');
    var error = $('state-error');
    loading.hidden = mode !== 'loading';
    error.hidden = mode !== 'error';
    chaptersEl.hidden = mode !== 'ready';
    controlsEl.hidden = mode !== 'ready';
  }

  function animateCounts(chapterEl) {
    state.countRafs.forEach(function (id) {
      cancelAnimationFrame(id);
    });
    state.countRafs = [];
    var nodes = chapterEl.querySelectorAll('[data-count]');
    Array.prototype.forEach.call(nodes, function (el) {
      var target = Number(el.dataset.count) || 0;
      if (reducedMotion || target === 0) {
        el.textContent = fmtInt(target);
        return;
      }
      el.textContent = '0';
      var startTs = 0;
      function tick(ts) {
        if (!startTs) startTs = ts;
        var p = Math.min(1, (ts - startTs) / 1000);
        var eased = 1 - Math.pow(1 - p, 3);
        el.textContent = fmtInt(target * eased);
        if (p < 1) {
          var id = requestAnimationFrame(tick);
          state.countRafs.push(id);
        } else {
          el.textContent = fmtInt(target);
        }
      }
      var raf = requestAnimationFrame(tick);
      state.countRafs.push(raf);
    });
  }

  function clearIntro() {
    state.introTimers.forEach(function (t) {
      clearTimeout(t);
    });
    state.introTimers = [];
    Array.prototype.forEach.call(document.querySelectorAll('.intro-stage'), function (el) {
      el.remove();
    });
  }

  function canIntroAvatars() {
    return !reducedMotion && state.data && state.data.users && (state.data.users.avatar_pool || []).length >= 3;
  }

  function canIntroCovers() {
    return !reducedMotion && state.data && state.data.favorites && (state.data.favorites.cover_pool || []).length >= 3;
  }

  function playAvatarIntro(chapterEl) {
    var pool = (state.data.users.avatar_pool || []).slice(0, 12);
    if (!pool.length) return;
    var n = pool.length;
    var wrap = document.createElement('div');
    wrap.className = 'intro-stage avatar-intro';
    wrap.setAttribute('aria-hidden', 'true');
    var cards = [];
    pool.forEach(function (url, i) {
      var angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      var card = document.createElement('div');
      card.className = 'avatar-card';
      card.style.setProperty('--i', String(i));
      card.style.setProperty('--fx', (Math.cos(angle) * 320).toFixed(1) + 'px');
      card.style.setProperty('--fy', (Math.sin(angle) * 220).toFixed(1) + 'px');
      card.style.setProperty('--rx', (Math.cos(angle) * 112).toFixed(1) + 'px');
      card.style.setProperty('--ry', (Math.sin(angle) * 78).toFixed(1) + 'px');
      card.textContent = '读';
      if (url) {
        var img = document.createElement('img');
        img.alt = '';
        img.src = url;
        img.onerror = function () {
          img.remove();
        };
        card.appendChild(img);
      }
      wrap.appendChild(card);
      cards.push(card);
    });
    chapterEl.appendChild(wrap);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        cards.forEach(function (c) {
          c.classList.add('is-in');
        });
      });
    });
    state.introTimers.push(
      setTimeout(function () {
        cards.forEach(function (c) {
          c.classList.remove('is-in');
          c.classList.add('is-out');
        });
      }, 1300)
    );
    state.introTimers.push(
      setTimeout(function () {
        wrap.remove();
      }, 1750)
    );
    console.debug('[annual_summary] avatar intro, count=' + n);
  }

  function renderTopBooks(index) {
    var wrap = $('card-books');
    if (!wrap) return;
    var pool = (state.data && state.data.favorites && state.data.favorites.cover_pool) || [];
    if (!pool.length) {
      wrap.hidden = true;
      return;
    }
    var n = pool.length;
    var start = index % n;
    var picks = [pool[start], n >= 2 ? pool[(start + 1) % n] : null, n >= 3 ? pool[(start + 2) % n] : null];
    wrap.hidden = false;
    [['top-book-center', picks[0]], ['top-book-left', picks[1]], ['top-book-right', picks[2]]].forEach(function (pair) {
      var el = wrap.querySelector('.' + pair[0]);
      var item = pair[1];
      if (!el) return;
      el.textContent = '';
      if (!item) {
        el.hidden = true;
        return;
      }
      el.hidden = false;
      el.textContent = String(item.title || '书').charAt(0);
      if (item.cover_url) {
        var img = document.createElement('img');
        img.alt = '';
        img.src = item.cover_url;
        img.onerror = function () {
          img.remove();
        };
        el.appendChild(img);
      }
    });
    wrap.style.animation = 'none';
    void wrap.offsetWidth;
    wrap.style.animation = '';
    console.debug('[annual_summary] top books chapter=' + index + ' start=' + start + ' pool=' + n);
  }

  function buildEndingCovers() {
    var wrap = $('ending-covers');
    if (!wrap) return;
    wrap.textContent = '';
    var covers = ((state.data.favorites || {}).cover_pool || []).slice(0, 12);
    wrap.hidden = !covers.length;
    if (!covers.length) return;
    var n = covers.length;
    covers.forEach(function (item, i) {
      var offset = i - (n - 1) / 2;
      var card = document.createElement('div');
      card.className = 'ending-cover-card';
      card.style.setProperty('--i', String(i));
      card.style.setProperty('--tx', (offset * 40).toFixed(1) + 'px');
      card.style.setProperty('--ty', (Math.abs(offset) * 8 - 5).toFixed(1) + 'px');
      card.style.setProperty('--rot', (offset * 5).toFixed(1) + 'deg');
      card.textContent = String(item.title || '书').charAt(0);
      if (item.cover_url) {
        var img = document.createElement('img');
        img.alt = '';
        img.src = item.cover_url;
        img.onerror = function () {
          img.remove();
        };
        card.appendChild(img);
      }
      wrap.appendChild(card);
    });
    console.debug('[annual_summary] ending covers, count=' + n);
  }

  function playCoverIntro(chapterEl) {
    var covers = (state.data.favorites.cover_pool || []).slice(0, 12);
    if (!covers.length) return;
    var n = covers.length;
    var wrap = document.createElement('div');
    wrap.className = 'intro-stage cover-intro';
    wrap.setAttribute('aria-hidden', 'true');
    var cards = [];
    covers.forEach(function (item, i) {
      var offset = i - (n - 1) / 2;
      var card = document.createElement('div');
      card.className = 'cover-card';
      card.style.setProperty('--i', String(i));
      card.style.setProperty('--tx', (offset * 44).toFixed(1) + 'px');
      card.style.setProperty('--ty', (Math.abs(offset) * 9 - 6).toFixed(1) + 'px');
      card.style.setProperty('--rot', (offset * 5).toFixed(1) + 'deg');
      card.textContent = String(item.title || '书').charAt(0);
      if (item.cover_url) {
        var img = document.createElement('img');
        img.alt = '';
        img.src = item.cover_url;
        img.onerror = function () {
          img.remove();
        };
        card.appendChild(img);
      }
      wrap.appendChild(card);
      cards.push(card);
    });
    chapterEl.appendChild(wrap);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        cards.forEach(function (c) {
          c.classList.add('is-in');
        });
      });
    });
    state.introTimers.push(
      setTimeout(function () {
        cards.forEach(function (c) {
          c.classList.remove('is-in');
          c.classList.add('is-out');
        });
      }, 1350)
    );
    state.introTimers.push(
      setTimeout(function () {
        wrap.remove();
      }, 1800)
    );
    console.debug('[annual_summary] cover intro, count=' + n);
  }

  function updatePlayUI() {
    controlsEl.classList.toggle('is-paused', !state.playing);
    playBtn.setAttribute('aria-label', state.playing ? '暂停' : '播放');
  }

  function updateProgress() {
    if (state.duration > 0) {
      var pct = Math.max(0, Math.min(100, (state.remaining / state.duration) * 100));
      progressBar.style.width = pct + '%';
    } else {
      progressBar.style.width = '0%';
    }
  }

  function stopTimer() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  function startTimer() {
    stopTimer();
    state.lastTs = 0;
    function loop(ts) {
      if (!state.playing || state.suspended) return;
      if (!state.lastTs) state.lastTs = ts;
      var dt = ts - state.lastTs;
      state.lastTs = ts;
      state.remaining = Math.max(0, state.remaining - dt);
      updateProgress();
      if (state.remaining <= 0) {
        state.rafId = 0;
        showChapter(state.current + 1);
        return;
      }
      state.rafId = requestAnimationFrame(loop);
    }
    state.rafId = requestAnimationFrame(loop);
  }

  function updateDots() {
    dotEls.forEach(function (dot, idx) {
      var active = idx === state.current;
      dot.classList.toggle('is-active', active);
      if (active) {
        dot.setAttribute('aria-current', 'step');
      } else {
        dot.removeAttribute('aria-current');
      }
    });
  }

  function showChapter(index) {
    if (!state.data) return;
    index = Math.max(0, Math.min(LAST_INDEX, index));
    stopTimer();
    clearIntro();
    state.current = index;
    stage.dataset.chapter = String(index);
    setText('chapter-counter', pad2(index + 1) + ' / ' + pad2(CHAPTER_COUNT));

    var targetEl = null;
    chapterEls.forEach(function (ch) {
      var idx = Number(ch.dataset.index);
      if (idx === index) {
        targetEl = ch;
        ch.hidden = false;
        ch.classList.remove('is-active', 'intro-delay');
      } else {
        ch.hidden = true;
        ch.classList.remove('is-active', 'intro-delay');
      }
    });
    if (targetEl) {
      if (index === 4 && canIntroAvatars()) targetEl.classList.add('intro-delay');
      if (index === 5 && canIntroCovers()) targetEl.classList.add('intro-delay');
      void targetEl.offsetWidth;
      targetEl.classList.add('is-active');
    }

    updateDots();
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === LAST_INDEX;
    stickerEls.forEach(function (slot) {
      slot.classList.toggle('is-active', Number(slot.dataset.for) === index);
    });

    state.duration = DURATIONS[index];
    state.remaining = state.duration;
    if (index === LAST_INDEX) {
      state.playing = false;
      state.pausedByUser = false;
    } else {
      state.playing = !state.pausedByUser;
    }
    updatePlayUI();
    updateProgress();

    if (targetEl) {
      animateCounts(targetEl);
      renderTopBooks(index);
      if (index === 4 && canIntroAvatars()) playAvatarIntro(targetEl);
      if (index === 5 && canIntroCovers()) playCoverIntro(targetEl);
    }
    if (state.playing) {
      startTimer();
    }
    console.debug('[annual_summary] chapter ->', index, CHAPTER_NAMES[index], 'playing=' + state.playing);
  }

  function togglePlay() {
    if (!state.data) return;
    if (state.current === LAST_INDEX) {
      state.pausedByUser = false;
      showChapter(0);
      return;
    }
    state.pausedByUser = !state.pausedByUser;
    state.playing = !state.pausedByUser;
    updatePlayUI();
    if (state.playing) {
      startTimer();
    } else {
      stopTimer();
    }
    console.debug('[annual_summary] toggle play ->', state.playing);
  }

  function buildDots() {
    CHAPTER_NAMES.forEach(function (name, idx) {
      var dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'dot';
      dot.setAttribute('aria-label', '第 ' + (idx + 1) + ' 章 ' + name);
      dot.addEventListener('click', function () {
        showChapter(idx);
      });
      dotsEl.appendChild(dot);
      dotEls.push(dot);
    });
  }

  function audioIsPlaying() {
    return !!(bgmEl && !bgmEl.paused && !bgmEl.ended);
  }

  function updateAudioUI() {
    if (!audioBtn) return;
    var playing = audioIsPlaying();
    audioBtn.classList.toggle('is-playing', playing);
    audioBtn.classList.toggle('is-muted', !playing);
    audioBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    audioBtn.setAttribute('aria-label', playing ? '暂停背景音乐' : '播放背景音乐');
  }

  function playAudio() {
    if (!bgmEl) return;
    bgmEl.volume = 0.55;
    var promise;
    try {
      promise = bgmEl.play();
    } catch (err) {
      console.debug('[annual_summary] bgm play failed', err && err.name);
      updateAudioUI();
      return;
    }
    if (promise && typeof promise.catch === 'function') {
      promise.catch(function (err) {
        console.debug('[annual_summary] bgm autoplay blocked', err && err.name);
        updateAudioUI();
      });
    }
    updateAudioUI();
  }

  function toggleAudio() {
    if (!bgmEl) return;
    if (bgmEl.paused) {
      audioWanted = true;
      playAudio();
    } else {
      audioWanted = false;
      bgmEl.pause();
      updateAudioUI();
    }
    console.debug('[annual_summary] bgm toggle playing=' + audioIsPlaying());
  }

  function bindAudio() {
    if (!bgmEl || !audioBtn) return;
    bgmEl.volume = 0.55;
    bgmEl.loop = true;
    audioBtn.addEventListener('click', toggleAudio);
    bgmEl.addEventListener('play', updateAudioUI);
    bgmEl.addEventListener('pause', updateAudioUI);
    bgmEl.addEventListener('ended', function () {
      if (!audioWanted) return;
      bgmEl.currentTime = 0;
      playAudio();
      console.debug('[annual_summary] bgm ended, loop restart');
    });
    bgmEl.addEventListener('error', function () {
      console.warn('[annual_summary] bgm load failed');
      audioBtn.hidden = true;
    });
    updateAudioUI();
    playAudio();
    var onGesture = function (event) {
      if (event && event.target && audioBtn.contains(event.target)) return;
      if (audioWanted && bgmEl.paused) playAudio();
      if (!audioWanted || !bgmEl.paused) {
        window.removeEventListener('pointerdown', onGesture, true);
        window.removeEventListener('keydown', onGesture, true);
      }
    };
    window.addEventListener('pointerdown', onGesture, true);
    window.addEventListener('keydown', onGesture, true);
  }

  function bindEvents() {
    prevBtn.addEventListener('click', function () {
      showChapter(state.current - 1);
    });
    nextBtn.addEventListener('click', function () {
      showChapter(state.current + 1);
    });
    playBtn.addEventListener('click', togglePlay);
    $('replay-btn').addEventListener('click', function () {
      state.pausedByUser = false;
      showChapter(0);
    });
    $('retry-btn').addEventListener('click', loadSummary);

    window.addEventListener('keydown', function (event) {
      var tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (tag === 'button' && (event.key === ' ' || event.key === 'Enter')) return;
      if (!state.data) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (state.current < LAST_INDEX) showChapter(state.current + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (state.current > 0) showChapter(state.current - 1);
      } else if (event.key === ' ' || event.code === 'Space') {
        event.preventDefault();
        togglePlay();
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        state.pausedByUser = false;
        showChapter(0);
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        state.suspended = true;
        stopTimer();
      } else {
        state.suspended = false;
        if (state.playing) startTimer();
      }
    });

    if (finePointer && !reducedMotion) {
      var pending = false;
      var lastX = 0;
      var lastY = 0;
      window.addEventListener('pointermove', function (event) {
        lastX = event.clientX;
        lastY = event.clientY;
        if (pending) return;
        pending = true;
        requestAnimationFrame(function () {
          pending = false;
          var rect = stage.getBoundingClientRect();
          var px = ((lastX - rect.left) / rect.width - 0.5) * 2;
          var py = ((lastY - rect.top) / rect.height - 0.5) * 2;
          stage.style.setProperty('--px', Math.max(-1, Math.min(1, px)).toFixed(3));
          stage.style.setProperty('--py', Math.max(-1, Math.min(1, py)).toFixed(3));
        });
      });
      window.addEventListener('pointerleave', function () {
        stage.style.setProperty('--px', '0');
        stage.style.setProperty('--py', '0');
      });
    }
  }

  function demoAvatar(letter, c1, c2) {
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + c1 + '"/><stop offset="1" stop-color="' + c2 + '"/></linearGradient></defs>' +
      '<rect width="96" height="96" fill="url(#g)"/>' +
      '<text x="48" y="62" font-size="42" font-family="sans-serif" font-weight="700" fill="#fff" text-anchor="middle">' +
      letter +
      '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function buildDemoData() {
    var demoCovers = ['三体', '活着', '百年孤独', '红楼梦', '小王子', '围城', '人类简史', '平凡的世界', '解忧杂货店', '月亮与六便士', '沉默的大多数', '万历十五年'];
    var demoColors = [
      ['#ea580c', '#f7931a'],
      ['#f7931a', '#ffd600'],
      ['#f7931a', '#ea580c'],
      ['#ffd600', '#f7931a'],
      ['#ea580c', '#ffd600'],
      ['#f7931a', '#ffd600'],
      ['#ea580c', '#f7931a'],
      ['#ffd600', '#ea580c'],
      ['#f7931a', '#ea580c'],
      ['#ea580c', '#ffd600'],
      ['#ffd600', '#f7931a'],
      ['#f7931a', '#ffd600'],
    ];
    return {
      year: 2026,
      generated_at: '2026-12-26 10:00:00',
      books: {
        total: 12846,
        added_this_year: 386,
        monthly_added: [18, 24, 36, 29, 44, 31, 22, 96, 40, 26, 12, 8],
        peak_month: 8,
        peak_month_count: 96,
        level: { index: 1, name: '学富五车', min: 1001, max: 10000 },
        physical: { titles: 34, total_copies: 52, added_copies_this_year: 7 },
      },
      reading: {
        total_seconds: 4820 * 3600 + 900,
        year_seconds: 1268 * 3600 + 1800,
        monthly_seconds: [82000, 91000, 142000, 108000, 120000, 96000, 78000, 165000, 112000, 88000, 64000, 52000],
        peak_month: 8,
        peak_month_seconds: 165000,
        peak_day: '2026-08-17',
        peak_day_seconds: 19200,
      },
      sharing: { year_downloads: 486, year_shares: 23 },
      users: {
        total: 128,
        top_reader: { id: 12, name: '阿橙', avatar: demoAvatar('橙', '#ea580c', '#f7931a'), seconds: 326 * 3600 + 600 },
        top_downloader: { id: 8, name: '小满', avatar: demoAvatar('满', '#f7931a', '#ffd600'), downloads: 96 },
        avatar_pool: [
          demoAvatar('橙', '#ea580c', '#f7931a'),
          demoAvatar('满', '#f7931a', '#ffd600'),
          demoAvatar('林', '#f7931a', '#ea580c'),
          demoAvatar('夏', '#ffd600', '#f7931a'),
          demoAvatar('舟', '#ea580c', '#ffd600'),
          demoAvatar('一', '#f7931a', '#ffd600'),
          demoAvatar('南', '#ea580c', '#f7931a'),
          demoAvatar('木', '#ffd600', '#ea580c'),
          demoAvatar('七', '#f7931a', '#ea580c'),
          demoAvatar('白', '#ea580c', '#ffd600'),
          demoAvatar('禾', '#ffd600', '#f7931a'),
          demoAvatar('川', '#f7931a', '#ffd600'),
        ],
      },
      favorites: {
        top_category: { name: '小说', seconds: 486 * 3600 },
        top_tag: { name: '科幻', seconds: 312 * 3600 },
        top_book: { book_id: 1024, title: '三体', authors: ['刘慈欣'], visits: 86, cover_url: '' },
        cover_pool: demoCovers.map(function (title, idx) {
          return { book_id: 1024 + idx, title: title, cover_url: '' };
        }),
      },
    };
  }

  function loadSummary() {
    showState('loading');
    var bridge = window.MyBooksToolBridge;
    var params = new URLSearchParams(window.location.search);
    var promise;
    if (bridge && typeof bridge.fetch === 'function') {
      promise = bridge.fetch('run').then(function (resp) {
        if (!resp || resp.err !== 'ok' || !resp.data) {
          throw new Error((resp && (resp.msg || resp.err)) || '接口返回异常');
        }
        return resp.data;
      });
    } else if (params.get('demo') === '1') {
      promise = Promise.resolve(buildDemoData());
    } else {
      promise = Promise.reject(new Error('请在 MyBooks 工具箱中打开本页面'));
    }
    return promise
      .then(function (data) {
        console.debug('[annual_summary] data loaded', data);
        state.data = data;
        state.pausedByUser = false;
        render(data);
        showState('ready');
        showChapter(0);
      })
      .catch(function (err) {
        console.error('[annual_summary] load failed', err);
        setText('error-msg', err && err.message ? err.message : String(err));
        showState('error');
      });
  }

  buildDots();
  bindAudio();
  bindEvents();
  loadSummary();
})();
