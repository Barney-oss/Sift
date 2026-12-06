(function () {
  'use strict';

  var app = document.getElementById('app');
  var edition = null;
  var current = null; // the story on screen, for Save and ideas
  var currentDate = null; // the edition that story came from
  var filter = null; // topic chip picked on Today (null = All)
  var found = []; // search and live results, opened at #/r/N
  var pastCache = {}; // past editions, by date

  // Topics people can pick. The edition file carries the list; this is the fallback.
  var DEFAULT_TOPICS = [
    { id: 'ai-design', label: 'AI design tools' }, { id: 'claude', label: 'Built with Claude' },
    { id: 'ux-research', label: 'UX research' }, { id: 'ui-craft', label: 'UI craft' },
    { id: 'design-systems', label: 'Design systems' }, { id: 'frontend', label: 'Front-end' },
    { id: 'motion', label: 'Motion and 3D' }, { id: 'typography', label: 'Typography' },
    { id: 'accessibility', label: 'Accessibility' }, { id: 'product', label: 'Product and startups' },
    { id: 'ai-news', label: 'AI news' }, { id: 'dev-tools', label: 'Dev tools' }
  ];

  var KIND = {
    claude: 'Built with Claude',
    build: 'Build',
    debate: 'Debate',
    steal: 'Steal this',
    news: 'Worth knowing',
    wildcard: 'Wildcard'
  };

  // ---------- small helpers ----------
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function safeUrl(u) {
    return /^https?:\/\//i.test(String(u || '')) ? esc(u) : '';
  }
  function store(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: fine */ }
  }

  var ICON = {
    arrow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>',
    back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
    check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
    search: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    plus: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
    x: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg>',
    clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
    chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    bigCheck: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
    mark: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4z"/></svg>',
    marked: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4z"/></svg>',
    trash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>',
    out: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
  };

  // ---------- read state (by story, so it holds when topics change the order) ----------
  function readKey() { return 'sift-read-' + edition.date; }
  function readSet() {
    // Older Sift kept story numbers: turn them into story keys.
    return store(readKey(), []).map(function (x) {
      return typeof x === 'number' ? (edition.stories[x] ? storyKey(edition.stories[x]) : '') : x;
    });
  }
  function isRead(st) { return readSet().indexOf(storyKey(st)) !== -1; }
  function markRead(st) {
    var r = readSet();
    var k = storyKey(st);
    if (r.indexOf(k) === -1) { r.push(k); save(readKey(), r); }
  }

  // ---------- topics: what this person picked ----------
  function catalog() { return (edition && edition.topicList) || DEFAULT_TOPICS; }
  function topicLabel(id) {
    var t = catalog().filter(function (x) { return x.id === id; })[0];
    return t ? t.label : id;
  }
  function myTopics() { return store('sift-topics', null); } // null: the standard edition
  function ownTopics() { return store('sift-own', []); }
  // The edition for this person: the standard one, or the stories that fit their topics.
  function composed() {
    var t = myTopics();
    var base = edition.stories;
    if (!t || !t.length) return base;
    var fits = function (s) { return !s.topics || s.topics.some(function (x) { return t.indexOf(x) !== -1; }); };
    var out = [];
    var seen = {};
    var add = function (s) { var k = storyKey(s); if (!seen[k]) { seen[k] = 1; out.push(s); } };
    base.forEach(function (s) { if (s.type !== 'wildcard' && fits(s)) add(s); });
    (edition.more || []).forEach(function (s) { if (t.indexOf(s['for']) !== -1) add(s); });
    out = out.slice(0, 15);
    base.forEach(function (s) { if (s.type === 'wildcard') add(s); });
    return out.length ? out : base;
  }
  // What Today shows right now (a topic chip narrows it).
  function list() {
    var all = composed();
    if (!filter) return all;
    var some = all.filter(function (s) { return s.topics && s.topics.indexOf(filter) !== -1; });
    return some.length ? some : all;
  }

  // ---------- saved stories and ideas (kept in this browser) ----------
  function savedList() { return store('sift-saved', []); }
  function ideas() { return store('sift-sparks', []); }
  function storyKey(st) { return st.url || st.title; }
  function isSaved(st) {
    var k = storyKey(st);
    return savedList().some(function (x) { return storyKey(x.story) === k; });
  }
  function toggleSave(st) {
    var list = savedList();
    var k = storyKey(st);
    var at = -1;
    list.forEach(function (x, n) { if (storyKey(x.story) === k) at = n; });
    if (at === -1) list.push({ story: st, date: currentDate || edition.date, savedAt: Date.now() });
    else list.splice(at, 1);
    save('sift-saved', list);
    return at === -1;
  }
  function addIdea(text, st) {
    var all = ideas();
    all.push({ text: text, date: currentDate || edition.date, from: st ? st.title : undefined, fromUrl: st ? st.url : undefined });
    save('sift-sparks', all);
  }
  function savedCount() { return savedList().length + ideas().length; }

  // ---------- Send to Focus (Hasset's desktop app, opened through a focus:// link) ----------
  // Only on computers: Focus on the phone doesn't take these links yet.
  var isComputer = !/android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
  var onComputer = isComputer && !store('sift-focus-off', false);
  var siftBase = location.origin + location.pathname.replace(/[^/]*$/, '');
  function focusHref(kind, text, st, date) {
    var q = new URLSearchParams();
    q.set('kind', kind);
    // Focus reads the whole story from this edition file, so the link stays short.
    // Ideas from a story go into that story's page, so they carry the same details.
    if (kind === 'story' || st) { q.set('src', siftBase); q.set('ed', date || (edition && edition.date) || ''); }
    if (text) q.set('text', String(text).slice(0, 2000));
    if (st && st.title) q.set('title', st.title);
    if (st && st.url) q.set('url', st.url);
    // The story itself goes along too, so Focus has it even if it can't read the edition file.
    if (kind === 'story' && st) {
      if (st.body) q.set('body', String(st.body).slice(0, 4000));
      if (st.type) q.set('type', st.type);
      if (st.source) q.set('source', st.source);
      if (st.byline) q.set('by', st.byline);
    }
    q.set('from', 'Sift');
    return 'focus://add?' + q.toString();
  }
  function sendIdeaLink(x, idx) {
    if (!onComputer) return '';
    if (x.sentAt) return '<span class="meta focus-send sent">In Focus</span>';
    return '<a class="text-btn focus-send' + (x.sentAt ? ' sent' : '') + '" href="' + esc(focusHref('idea', x.text, x.from ? { title: x.from, url: x.fromUrl } : null, x.date)) + '"' +
      (idx != null ? ' data-sent-idea="' + idx + '"' : '') + '>' + (x.sentAt ? 'Sent to Focus' : 'Send to Focus') + '</a>';
  }
  // Saving on a computer also sends it to Focus. Must run inside the click/submit, so Chrome allows it.
  function openFocus(href) {
    // A moment later, so the screen updates first. Chrome still counts it as part of the tap.
    setTimeout(function () {
      try { window.location.href = href; } catch (err) { /* Focus not installed: the save still counts */ }
    }, 60);
  }
  function storySummary(st) {
    return st.dek || (st.body ? String(st.body).split(/\n\s*\n/)[0] : '');
  }
  function sendStoryLink(st) {
    if (!onComputer || !st) return '';
    var summary = st.dek || (st.body ? String(st.body).split(/\n\s*\n/)[0] : '');
    return '<a class="text-btn focus-send" href="' + esc(focusHref('story', summary, st)) + '">Send story to Focus</a>';
  }

  function ideaForm(label) {
    return '<form class="idea-form" data-form="idea">' +
      '<label for="idea-text" class="label label--plain">' + esc(label || 'Save an idea') + '</label>' +
      '<textarea id="idea-text" rows="2" placeholder="Something this sparked, a thing to try, a note to self"></textarea>' +
      '<button type="submit" class="btn btn--outline">' + ICON.mark + 'Save idea</button>' +
      '<p class="idea-saved meta" hidden>' + ICON.check + ' Saved to your ideas</p>' +
      '</form>';
  }

  // A short taste of a story for the home list.
  function preview(st) {
    var t = st.dek || st.body || (st.views && st.views[0] && st.views[0].text) || st.why || '';
    t = String(t).split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
    return t.length > 170 ? t.slice(0, 169).replace(/\s+\S*$/, '') + '…' : t;
  }

  function progress(count, total, label) {
    var bars = '';
    for (var i = 0; i < total; i++) bars += '<span class="' + (i < count ? 'on' : '') + '"></span>';
    return '<div class="progress" role="img" aria-label="' + esc(label) + '" style="grid-template-columns: repeat(' + total + ', minmax(0, 1fr))">' + bars + '</div>';
  }

  // ---------- screens ----------
  function avatar(size) {
    var name = store('sift-name', '');
    return '<span class="avatar' + (size ? ' avatar--' + size : '') + '" aria-hidden="true">' + esc((name.trim()[0] || 'S').toUpperCase()) + '</span>';
  }

  function topicRow() {
    var t = myTopics();
    var own = ownTopics();
    if ((!t || !t.length) && !own.length) return '';
    var chip = function (id, label, cls) {
      var on = filter === id;
      return '<button type="button" class="tchip' + (on ? ' on' : '') + (cls ? ' ' + cls : '') + '" data-action="filter" data-id="' + esc(id || '') + '" aria-pressed="' + on + '">' + esc(label) + '</button>';
    };
    return '<nav class="topic-row" aria-label="Your topics">' + chip(null, 'All') +
      (t || []).map(function (id) { return chip(id, topicLabel(id)); }).join('') +
      own.map(function (w) { return '<a class="tchip own" href="#/search/' + encodeURIComponent(w) + '">' + esc(w) + '</a>'; }).join('') +
      '<a class="tchip tchip--icon" href="#/topics" aria-label="Edit topics">' + ICON.plus + '</a></nav>';
  }

  // Your own topics: looked up live when Today opens, kept for the day.
  function ownBoxes() {
    return ownTopics().slice(0, 3).map(function (w, k) {
      return '<section class="own-box" id="own-' + k + '" aria-live="polite">' +
        '<span class="row-between"><span class="label label--accent">Your own topic · ' + esc(w) + '</span><span class="meta">looking…</span></span></section>';
    }).join('');
  }
  function fillOwnBoxes() {
    ownTopics().slice(0, 3).forEach(function (w, k) {
      var key = 'sift-live-' + edition.date + '-' + w.toLowerCase();
      var cached = null;
      try { cached = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch (e) { cached = null; }
      var show = function (items) {
        var box = document.getElementById('own-' + k);
        if (!box) return;
        var top = items.slice(0, 3).map(function (r) {
          var n = found.push(r) - 1;
          return '<a class="own-item" href="#/r/' + n + '"><span class="row-title">' + esc(r.title) + '</span>' +
            '<span class="meta">' + esc([r.source, ago(r.at)].filter(Boolean).join(' · ')) + '</span></a>';
        }).join('');
        box.innerHTML = '<span class="row-between"><span class="label label--accent">Your own topic · ' + esc(w) + '</span>' +
          '<span class="meta">' + (cached ? 'found today' : 'found just now') + '</span></span>' +
          (top || '<p class="meta" style="margin:0">Nothing new from the past month.</p>') +
          (items.length > 3 ? '<a class="text-btn" href="#/search/' + encodeURIComponent(w) + '">See ' + (items.length - 3) + ' more</a>' : '');
      };
      if (cached) { show(cached); return; }
      searchAll(w).then(function (items) {
        try { sessionStorage.setItem(key, JSON.stringify(items.slice(0, 12))); } catch (e) { /* full: fine */ }
        show(items);
      });
    });
  }

  function renderToday() {
    current = null;
    var s = list();
    var read = s.filter(isRead).length;
    var lead = s[0];
    var rows = '';
    for (var i = 1; i < s.length; i++) {
      var st = s[i];
      var done = isRead(st);
      var topic = myTopics() && st.topics ? topicLabel(st['for'] || st.topics.filter(function (x) { return (myTopics() || []).indexOf(x) !== -1; })[0] || '') : '';
      rows += '<a href="#/s/' + (i + 1) + '" class="story-row' + (done ? ' read' : '') + '">' +
        '<span class="row-between"><span class="label label--accent">' + esc([topic, KIND[st.type] || st.type].filter(Boolean).join(' · ')) + '</span>' +
          (done ? '<span class="check meta" aria-label="Read">' + ICON.check + '</span>' : '') + '</span>' +
        '<span class="row-title">' + esc(st.title) + '</span>' +
        (preview(st) ? '<span class="preview">' + esc(preview(st)) + '</span>' : '') +
        '<span class="meta">' + esc([st.source, st.minutes ? st.minutes + ' min' : ''].filter(Boolean).join(' · ')) + '</span>' +
        '</a>';
    }
    var minutes = s.reduce(function (n, x) { return n + (x.minutes || 1); }, 0);
    app.innerHTML =
      '<header class="masthead"><span class="wordmark">Sift</span>' +
        '<span class="masthead-right"><span class="meta date-label">' + esc(edition.dateLabel) + '</span>' +
        '<a class="icon-link" href="#/search" aria-label="Search">' + ICON.search + '</a>' +
        '<a class="icon-link" href="#/me" aria-label="Your profile, saved stories and ideas">' + avatar() + '</a></span></header>' +
      topicRow() +
      '<div class="edition-info">' +
        '<div class="row-between"><span class="label label--plain">Edition ' + esc(String(edition.edition).padStart(2, '0')) + '</span>' +
        '<span class="meta">' + s.length + ' stories · about ' + esc(minutes || edition.minutes || 6) + ' min</span></div>' +
        progress(read, s.length, read + ' of ' + s.length + ' stories read') +
      '</div>' +
      '<a class="lead" href="#/s/1">' +
        '<span class="label label--accent">Lead story · ' + esc(KIND[lead.type] || lead.type) + '</span>' +
        '<span class="headline">' + esc(lead.title) + '</span>' +
        (lead.dek ? '<span class="dek">' + esc(lead.dek) + '</span>' : '') +
        '<span class="row-between meta"><span>' + esc(lead.source || '') + (lead.minutes ? ' · ' + esc(lead.minutes) + ' min' : '') + '</span>' +
        '<span class="read">' + (isRead(lead) ? 'Read again' : 'Read') + ICON.arrow + '</span></span>' +
      '</a>' +
      (rows ? '<nav class="list" aria-label="In this edition"><span class="label label--plain">In this edition</span>' + rows + '</nav>' : '') +
      ownBoxes() +
      (read >= s.length
        ? '<a class="btn btn--accent" href="#/done">You\'re caught up' + ICON.check + '</a>'
        : '<p class="footnote">No feed. When these are done, you\'re done.</p>') +
      (navigator.onLine === false ? '<p class="footnote">You\'re offline. This is the last edition Sift saved.</p>' : '') +
      installCard();
    fillOwnBoxes();
  }

  function saveButton(st) {
    var on = isSaved(st);
    return '<button type="button" class="save-btn' + (on ? ' on' : '') + '" data-action="toggle-save" aria-pressed="' + on + '">' +
      (on ? ICON.marked + 'Saved' : ICON.mark + 'Save') + '</button>';
  }

  function topbar(back, backLabel, pos, st) {
    return '<div class="topbar"><a class="back" href="' + back + '">' + ICON.back + esc(backLabel) + '</a>' +
      '<span class="topbar-right">' + (pos ? '<span class="meta">' + esc(pos) + '</span>' : '') + saveButton(st) + '</span></div>';
  }

  function head(st) {
    return '<div class="story-head">' +
      '<span class="label label--accent">' + esc(KIND[st.type] || st.type) + (st.type === 'wildcard' ? ' · Outside tech' : '') + '</span>' +
      '<h1 class="headline">' + esc(st.title) + '</h1>' +
      (st.byline || st.source ? '<span class="meta">' + esc([st.byline, st.source && 'on ' + st.source].filter(Boolean).join(' · ')) + '</span>' : '') +
      '</div>';
  }

  function why(st) {
    return st.why ? '<div class="panel panel--tint"><span class="label label--plain">Why it made the cut</span><p>' + esc(st.why) + '</p></div>' : '';
  }

  function quote(q, label, cls) {
    if (!q || !q.text) return '';
    return '<figure class="panel ' + (cls || 'panel--tint') + '">' +
      '<span class="label label--plain">' + esc(label || 'What people said') + '</span>' +
      '<blockquote>' + paras('\u201C' + q.text + '\u201D') + '</blockquote>' +
      (q.author ? '<figcaption>' + esc(q.author) + '</figcaption>' : '') +
      '</figure>';
  }

  function signals(st) {
    if (!st.signals || !st.signals.length) return '';
    return '<div class="signals"><span class="label label--plain">Why it\'s here</span><span class="meta">' +
      st.signals.map(esc).join(' · ') + '</span></div>';
  }

  function statPair(stat) {
    if (!stat || !stat.before || !stat.after) return '';
    return '<div class="stat-pair">' +
      '<div class="stat"><span class="stat-value" style="color:var(--muted)">' + esc(stat.before.value) + '</span><span class="stat-label">' + esc(stat.before.label) + '</span></div>' +
      '<span aria-hidden="true">' + ICON.arrow + '</span>' +
      '<div class="stat"><span class="stat-value accent">' + esc(stat.after.value) + '</span><span class="stat-label">' + esc(stat.after.label) + '</span></div>' +
      '</div>';
  }

  function paras(text) {
    return String(text || '').split(/\n\s*\n/).filter(Boolean)
      .map(function (p) { return '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>'; }).join('');
  }

  function conversation(st) {
    var list = st.discussion || [];
    if (!list.length) return st.quote ? quote(st.quote) : '';
    return '<section class="section"><span class="label label--plain">What people said</span><ul class="comments">' +
      list.map(function (c) {
        return '<li>' + paras(c.text) + (c.author ? '<span class="meta">' + esc(c.author) + '</span>' : '') + '</li>';
      }).join('') + '</ul></section>';
  }

  function credit(st) {
    var src = safeUrl(st.url);
    var talk = safeUrl(st.discussionUrl);
    var bits = [];
    if (src) bits.push('<a href="' + src + '" target="_blank" rel="noopener noreferrer">' + (st.source ? esc(st.source) : 'Source') + '</a>');
    else if (st.source) bits.push(esc(st.source));
    if (talk && talk !== src) bits.push('<a href="' + talk + '" target="_blank" rel="noopener noreferrer">Join the discussion</a>');
    return bits.length ? '<p class="credit">From ' + bits.join(' · ') + '</p>' : '';
  }

  function bodyFor(st) {
    var html = st.body ? '<div class="body">' + paras(st.body) + '</div>' : '';
    if (st.type === 'build' || st.type === 'claude') {
      html += statPair(st.stat);
      if (st.made && st.made.length) {
        html += '<div class="section"><span class="label label--plain">How it was made</span><div class="chips">' +
          st.made.map(function (m) { return '<span class="chip">' + esc(m) + '</span>'; }).join('') + '</div></div>';
      }
      html += why(st) + conversation(st);
    } else if (st.type === 'debate' && st.views && st.views.length) {
      var labels = ['One view', 'Another view', 'Also worth reading'];
      var looks = ['panel--solid', 'panel--outline', 'panel--tint'];
      html += '<div class="stack">' + st.views.slice(0, 3).map(function (v, k) {
        return quote(v, labels[k], looks[k]);
      }).join('') + '</div>' + conversation(st);
    } else if (st.type === 'debate') {
      html += '<div class="stack">' +
        (st['for'] ? '<div class="panel panel--solid"><span class="label label--plain">The case for</span><p>' + esc(st['for']) + '</p></div>' : '') +
        (st.against ? '<div class="panel panel--outline"><span class="label label--plain">The worry</span><p>' + esc(st.against) + '</p></div>' : '') +
        (st.agree ? '<div class="panel panel--tint"><span class="label label--plain">Where people agree</span><p>' + esc(st.agree) + '</p></div>' : '') +
        '</div>';
    } else if (st.type === 'steal') {
      if (st.stats && st.stats.length) {
        html += '<div class="stat-grid">' + st.stats.slice(0, 2).map(function (x, k) {
          return '<div class="stat"><span class="stat-value' + (k === 0 ? ' accent' : '') + '">' + esc(x.value) + '</span><span class="stat-label">' + esc(x.label) + '</span></div>';
        }).join('') + '</div>';
      }
      if (st.code) html += '<div class="section"><span class="label label--plain">The pattern</span><pre class="code"><code>' + esc(st.code) + '</code></pre></div>';
      if (st.note) html += '<p class="meta" style="margin:0;line-height:1.45">' + esc(st.note) + '</p>';
      html += why(st) + conversation(st);
    } else {
      html += why(st) + conversation(st);
    }
    return html + signals(st);
  }

  // One story on screen. o: {back, backLabel, pos, prev, next, nextLabel, date, foot}
  function reader(st, o) {
    current = st; currentDate = o.date || edition.date;
    var pager = '';
    if (o.prev || o.next) {
      pager = '<div class="pager">' +
        (o.prev ? '<a class="btn btn--outline" href="' + o.prev + '">' + ICON.back + 'Previous</a>' : '<a class="btn btn--outline" href="' + o.back + '">' + esc(o.backLabel === 'Today' ? 'All stories' : 'Back') + '</a>') +
        (o.next ? '<a class="btn ' + (o.nextLabel ? 'btn--accent' : 'btn--solid') + '" href="' + o.next + '">' + esc(o.nextLabel || 'Next') + (o.nextLabel ? ICON.check : ICON.arrow) + '</a>' : '') +
        '</div>';
    }
    app.innerHTML = topbar(o.back, o.backLabel, o.pos, st) + head(st) + bodyFor(st) +
      (o.loading ? '<p class="meta">Getting the rest of it…</p>' : '') +
      ideaForm('An idea from this?') +
      '<div class="actions actions--stack">' + credit(st) + (pager || o.foot || '') + '</div>';
  }

  function renderStory(i) {
    var s = list();
    if (i < 0 || i >= s.length) { location.hash = '#/'; return; }
    var st = s[i];
    markRead(st);
    reader(st, {
      back: '#/', backLabel: 'Today', pos: (i + 1) + ' of ' + s.length,
      prev: i > 0 ? '#/s/' + i : '',
      next: i + 1 < s.length ? '#/s/' + (i + 2) : '#/done',
      nextLabel: i + 1 < s.length ? '' : 'Finish edition'
    });
    window.scrollTo(0, 0);
  }

  // ---------- saved screen ----------
  function renderSaved() {
    current = null;
    var list = savedList();
    var all = ideas();
    var ideaItems = all.map(function (x, idx) {
      return '<li><p>' + esc(x.text) + '</p>' +
        '<span class="row-between meta"><span>' + (x.from ? 'From: ' + esc(x.from) : esc(x.date || '')) + '</span>' +
        '<span class="idea-tools">' + sendIdeaLink(x, idx) +
        '<button type="button" class="icon-btn" data-action="delete-idea" data-index="' + idx + '" aria-label="Delete idea">' + ICON.trash + '</button></span></span></li>';
    }).reverse().join('');
    var storyItems = list.map(function (x, idx) {
      return '<li><a href="#/saved/' + idx + '">' +
        '<span class="label label--accent">' + esc(KIND[x.story.type] || x.story.type) + '</span>' +
        '<span class="saved-title">' + esc(x.story.title) + '</span>' +
        '<span class="meta">' + esc(x.date || '') + (x.story.source ? ' · ' + esc(x.story.source) : '') + '</span></a></li>';
    }).reverse().join('');
    app.innerHTML =
      '<div class="topbar"><a class="back" href="#/me">' + ICON.back + 'Profile</a><a class="back" href="#/">Today</a></div>' +
      '<h1 class="headline">Saved</h1>' +
      ideaForm('Jot down an idea') +
      '<section class="section"><div class="row-between"><span class="label label--plain">Ideas (' + all.length + ')</span>' +
        (all.length ? '<button type="button" class="text-btn" data-action="copy-ideas">Copy all</button>' : '') + '</div>' +
        (all.length ? '<ul class="comments saved-ideas">' + ideaItems + '</ul>' : '<p class="meta" style="margin:0">No ideas yet. Anything you jot down here or under a story lands in this list.</p>') +
      '</section>' +
      '<section class="section"><span class="label label--plain">Stories (' + list.length + ')</span>' +
        (list.length ? '<ul class="saved-stories">' + storyItems + '</ul>' : '<p class="meta" style="margin:0">Tap Save on any story to keep it here after the edition changes.</p>') +
      '</section>' +
      '<p class="footnote">Saved items live in this browser on this device.</p>';
    window.scrollTo(0, 0);
  }

  function renderSavedStory(k) {
    var x = savedList()[k];
    if (!x) { location.hash = '#/saved'; return; }
    reader(x.story, { back: '#/saved', backLabel: 'Saved', date: x.date, foot: '<a class="btn btn--outline" href="#/saved">Back to saved</a>' });
    window.scrollTo(0, 0);
  }

  function renderDone() {
    current = null;
    var s = list();
    var read = s.filter(isRead);
    var sparks = store('sift-sparks', []);
    var list = sparks.length
      ? '<div class="sparks"><div class="row-between"><span class="label label--plain">Your ideas</span><a class="meta" href="#/saved">See all</a></div><ul>' +
        sparks.slice(-5).reverse().map(function (x) { return '<li>' + esc(x.text) + '</li>'; }).join('') + '</ul></div>'
      : '';
    app.innerHTML =
      '<div class="done-head done">' +
        '<div class="done-check">' + ICON.bigCheck + '</div>' +
        '<h1 class="headline">You\'re caught up.</h1>' +
        '<p class="body" style="color:var(--muted)">' + read.length + ' of ' + s.length + ' stories. That\'s everything for today.</p>' +
        progress(read.length, s.length, read.length + ' of ' + s.length + ' stories read') +
      '</div>' +
      '<form class="make" id="make">' +
        '<span class="headline">What will you make with this?</span>' +
        '<label for="idea">One idea is enough</label>' +
        '<textarea id="idea" rows="3" placeholder="e.g. add a dark mode to my portfolio"></textarea>' +
        '<button type="submit" class="btn btn--save">Save idea</button>' +
      '</form>' +
      list +
      '<div class="done-foot"><span class="meta">Next edition tomorrow at 5:00</span><a href="#/">Back to today\'s edition</a></div>';

    document.getElementById('make').addEventListener('submit', function (e) {
      e.preventDefault();
      var t = document.getElementById('idea').value.trim();
      if (!t) { document.getElementById('idea').focus(); return; }
      addIdea(t);
      renderDone();
      var form = document.getElementById('make');
      form.querySelector('button').outerHTML = '<div class="saved-note">' + ICON.check + 'Saved for later</div>';
    });
    window.scrollTo(0, 0);
  }

  function route() {
    if (!edition) return;
    var h = location.hash || '#/';
    var m;
    if ((m = h.match(/^#\/s\/(\d+)$/))) renderStory(parseInt(m[1], 10) - 1);
    else if ((m = h.match(/^#\/saved\/(\d+)$/))) renderSavedStory(parseInt(m[1], 10));
    else if (h === '#/saved') renderSaved();
    else if (h === '#/done') renderDone();
    else if (h === '#/welcome') renderTopics(true);
    else if (h === '#/topics') renderTopics(false);
    else if (h === '#/search') renderSearchStart();
    else if ((m = h.match(/^#\/search\/(.+)$/))) renderSearch(decodeURIComponent(m[1]));
    else if ((m = h.match(/^#\/r\/(\d+)$/))) renderFound(parseInt(m[1], 10));
    else if (h === '#/me') renderProfile();
    else if (h === '#/past') renderPast();
    else if ((m = h.match(/^#\/past\/(\d{4}-\d\d-\d\d)$/))) renderPastEdition(m[1]);
    else if ((m = h.match(/^#\/past\/(\d{4}-\d\d-\d\d)\/(\d+)$/))) renderPastStory(m[1], parseInt(m[2], 10));
    else renderToday();
  }

  // ---------- live lookups: search and your own topics ----------
  function ago(ms) {
    if (!ms) return '';
    var h = (Date.now() - ms) / 36e5;
    if (h < 1) return 'just now';
    if (h < 24) return Math.round(h) + ' h ago';
    var d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : d < 7 ? d + ' days ago' : d < 14 ? '1 week ago' : Math.round(d / 7) + ' weeks ago';
  }
  function htmlText(h) {
    var doc = new DOMParser().parseFromString(String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n'), 'text/html');
    return (doc.body.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }
  function stripMd(md) {
    return String(md || '')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/^\s{0,3}#{1,6}\s*/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '• ')
      .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1')
      .replace(/^\s*\|.*\|\s*$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  function getJSON(url, headers) {
    return fetch(url, { headers: headers || {} }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  var SOURCES = ['Hacker News', 'GitHub', 'Mastodon', 'Dev.to'];
  var searchCache = {};

  // Everything from the past month that matches, the best ones from each place, mixed.
  function searchAll(q) {
    var key = q.toLowerCase();
    if (searchCache[key]) return Promise.resolve(searchCache[key]);
    var month = Math.floor(Date.now() / 1000) - 30 * 86400;
    var monthDate = new Date(month * 1000).toISOString().slice(0, 10);
    var tag = key.replace(/[^a-z0-9]/g, '');
    var enc = encodeURIComponent(q);
    var hn = getJSON('https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=12&numericFilters=created_at_i>' + month + ',points>3&query=' + enc)
      .then(function (d) {
        return (d.hits || []).map(function (h) {
          var talk = 'https://news.ycombinator.com/item?id=' + h.objectID;
          return { source: 'Hacker News', what: (h.points || 0) + ' points', title: h.title, url: h.url || talk, discussionUrl: talk,
            byline: h.author, score: h.points || 0, comments: h.num_comments || 0, at: (h.created_at_i || 0) * 1000,
            body: htmlText(h.story_text), type: 'news', more: { hn: h.objectID } };
        });
      });
    var gh = getJSON('https://api.github.com/search/repositories?sort=stars&order=desc&per_page=8&q=' + enc + '+pushed:>' + monthDate)
      .then(function (d) {
        return (d.items || []).map(function (r) {
          return { source: 'GitHub', what: 'repo · ' + r.stargazers_count + ' stars', title: r.full_name + (r.description ? ': ' + r.description : ''),
            url: r.html_url, byline: r.owner && r.owner.login, score: r.stargazers_count || 0, at: Date.parse(r.pushed_at) || 0,
            body: r.description || '', type: 'build', more: { gh: r.full_name } };
        });
      });
    var masto = !tag ? Promise.resolve([]) : getJSON('https://mastodon.social/api/v1/timelines/tag/' + tag + '?limit=30')
      .then(function (list) {
        return (list || []).filter(function (p) { return !p.in_reply_to_id && !p.sensitive && !p.spoiler_text && Date.parse(p.created_at) > month * 1000; })
          .map(function (p) {
            var text = htmlText(p.content).replace(/#\s+(\w)/g, '#$1');
            var first = text.split(/(?<=[.!?])\s/)[0].replace(/#(\w)/g, '$1');
            return { source: 'Mastodon', what: 'post', title: first.length > 90 ? first.slice(0, 89).replace(/\s+\S*$/, '') + '…' : first,
              url: p.url, byline: p.account && (p.account.display_name || p.account.acct), score: (p.favourites_count || 0) + (p.reblogs_count || 0),
              comments: p.replies_count || 0, at: Date.parse(p.created_at) || 0, body: text, type: 'news', isPost: true };
          }).filter(function (r) { return r.body.length > 40; });
      });
    var devto = !tag ? Promise.resolve([]) : getJSON('https://dev.to/api/articles?per_page=10&top=30&tag=' + tag)
      .then(function (list) {
        return (list || []).map(function (a) {
          return { source: 'Dev.to', what: 'article', title: a.title, url: a.url, discussionUrl: a.url, byline: a.user && a.user.name,
            score: a.positive_reactions_count || 0, comments: a.comments_count || 0, at: Date.parse(a.published_at) || 0,
            body: a.description || '', minutes: a.reading_time_minutes, type: 'steal', more: { devto: a.id } };
        });
      });
    var settle = function (p) { return p.then(function (x) { return x; }, function () { return []; }); };
    return Promise.all([hn, gh, masto, devto].map(settle)).then(function (parts) {
      // Best first inside each place, then take turns, so no one place fills the list.
      parts.forEach(function (p) { p.sort(function (a, b) { return b.score - a.score; }); });
      var mixed = [];
      for (var k = 0; mixed.length < 20 && k < 12; k++) parts.forEach(function (p) { if (p[k] && mixed.length < 20) mixed.push(p[k]); });
      searchCache[key] = mixed;
      return mixed;
    });
  }

  // Opening a result: get the rest of it (comments, README, the article) so it reads inside Sift.
  function fillMore(r) {
    var m = r.more || {};
    if (m.hn) {
      return getJSON('https://hn.algolia.com/api/v1/items/' + m.hn).then(function (it) {
        if (it.text && !r.body) r.body = htmlText(it.text);
        r.discussion = (it.children || []).filter(function (c) { return c.text; }).slice(0, 6)
          .map(function (c) { var t = htmlText(c.text); return { text: t.length > 700 ? t.slice(0, 699).replace(/\s+\S*$/, '') + '…' : t, author: c.author }; });
      });
    }
    if (m.gh) {
      return fetch('https://api.github.com/repos/' + m.gh + '/readme', { headers: { Accept: 'application/vnd.github.raw' } })
        .then(function (res) { if (!res.ok) throw new Error(res.status); return res.text(); })
        .then(function (md) { var t = stripMd(md); if (t) r.body = t.length > 3000 ? t.slice(0, 2999).replace(/\s+\S*$/, '') + '…' : t; });
    }
    if (m.devto) {
      return getJSON('https://dev.to/api/articles/' + m.devto).then(function (a) {
        var t = stripMd(a.body_markdown);
        if (t) r.body = t.length > 6000 ? t.slice(0, 5999).replace(/\s+\S*$/, '') + '…' : t;
      });
    }
    return Promise.resolve();
  }

  function renderFound(n) {
    var r = found[n];
    if (!r) { location.hash = '#/search'; return; }
    var back = r.q ? '#/search/' + encodeURIComponent(r.q) : '#/';
    var o = { back: back, backLabel: r.q ? 'Results' : 'Today', date: edition.date, foot: '<a class="btn btn--outline" href="' + back + '">Back</a>' };
    if (r.more && !r.filled) {
      o.loading = true;
      reader(r, o);
      fillMore(r).then(function () {}, function () {}).then(function () {
        r.filled = true;
        if (location.hash === '#/r/' + n) { o.loading = false; reader(r, o); }
      });
    } else reader(r, o);
    window.scrollTo(0, 0);
  }

  function searchForm(q) {
    return '<form class="search-form" role="search" data-form="search">' +
      '<a class="icon-link back-icon" href="#/" aria-label="Back to today">' + ICON.back + '</a>' +
      '<label for="q" class="visually-hidden">Search</label>' +
      '<span class="search-field"><input id="q" type="search" enterkeyhint="search" autocomplete="off" value="' + esc(q || '') + '" placeholder="Search Hacker News, GitHub, Mastodon…">' +
      (q ? '<a class="icon-link clear" href="#/search" aria-label="Clear search">' + ICON.x + '</a>' : '') + '</span></form>';
  }

  function renderSearchStart() {
    current = null;
    var recent = store('sift-searches', []);
    var picks = (myTopics() || []).map(topicLabel);
    var own = ownTopics();
    if (!picks.length && !own.length) picks = catalog().slice(0, 4).map(function (t) { return t.label; });
    app.innerHTML = searchForm('') +
      (recent.length ? '<section class="section"><span class="label label--plain">Recent</span><div class="rows">' +
        recent.map(function (q) { return '<a class="row-link" href="#/search/' + encodeURIComponent(q) + '">' + ICON.clock + '<span>' + esc(q) + '</span></a>'; }).join('') +
        '</div></section>' : '') +
      '<section class="section"><span class="label label--plain">' + (myTopics() || own.length ? 'From your topics' : 'Try one of these') + '</span><div class="chips">' +
        picks.map(function (w) { return '<a class="tchip" href="#/search/' + encodeURIComponent(w) + '">' + esc(w) + '</a>'; }).join('') +
        own.map(function (w) { return '<a class="tchip own" href="#/search/' + encodeURIComponent(w) + '">' + esc(w) + '</a>'; }).join('') +
      '</div></section>' +
      '<div class="note-card"><strong>Search stays calm too</strong><span class="meta">You see the 20 best matches from the past month, not an endless list. Everything opens inside Sift.</span></div>';
    var box = document.getElementById('q');
    if (box) box.focus();
  }

  var searchView = { source: null, newest: false };
  function renderSearch(q) {
    current = null;
    app.innerHTML = searchForm(q) + '<p class="meta searching">Searching Hacker News, GitHub, Mastodon and Dev.to…</p>';
    searchAll(q).then(function (items) {
      if (location.hash !== '#/search/' + encodeURIComponent(q) && decodeURIComponent(location.hash.slice(9)) !== q) return;
      items.forEach(function (r) { r.q = q; });
      var counts = {};
      items.forEach(function (r) { counts[r.source] = (counts[r.source] || 0) + 1; });
      var shown = items.filter(function (r) { return !searchView.source || r.source === searchView.source; });
      if (searchView.newest) shown = shown.slice().sort(function (a, b) { return b.at - a.at; });
      var chip = function (src, label) {
        var on = searchView.source === src;
        return '<button type="button" class="tchip' + (on ? ' on' : '') + '" data-action="search-source" data-src="' + esc(src || '') + '" aria-pressed="' + on + '">' + esc(label) + '</button>';
      };
      var following = ownTopics().some(function (w) { return w.toLowerCase() === q.toLowerCase(); });
      var rows = shown.map(function (r) {
        var n = found.push(r) - 1;
        return '<a class="result" href="#/r/' + n + '">' +
          '<span class="row-between meta"><span class="result-src">' + esc(r.source + ' · ' + r.what) + '</span><span>' + esc(ago(r.at)) + '</span></span>' +
          (r.isPost ? '<span class="result-post">' + esc(r.body.length > 220 ? r.body.slice(0, 219).replace(/\s+\S*$/, '') + '…' : r.body) + '</span>'
            : '<span class="row-title">' + esc(r.title) + '</span>' +
              (r.body && r.title.indexOf(r.body.split(/\n/)[0].slice(0, 60)) === -1 ? '<span class="preview">' + esc(r.body.split(/\n/)[0].slice(0, 160)) + '</span>' : '')) +
          '</a>';
      }).join('');
      app.innerHTML = searchForm(q) +
        (items.length ? '<div class="topic-row" role="group" aria-label="Sources">' + chip(null, 'All · ' + items.length) +
          SOURCES.filter(function (x) { return counts[x]; }).map(function (x) { return chip(x, x + ' · ' + counts[x]); }).join('') + '</div>' +
          '<div class="row-between"><span class="label label--plain">' + (searchView.newest ? 'Newest first' : 'Best matches') + '</span>' +
          '<button type="button" class="text-btn" data-action="search-sort">' + (searchView.newest ? 'Best matches' : 'Newest first') + '</button></div>' +
          '<div class="results">' + rows + '</div>'
          : '<p class="meta">' + (navigator.onLine === false ? 'You\'re offline, so search can\'t reach anything right now.' : 'Nothing from the past month. Try fewer or simpler words.') + '</p>') +
        (following ? '<p class="meta" style="text-align:center">You follow “' + esc(q) + '”. It shows on Today.</p>'
          : '<button type="button" class="btn btn--outline" data-action="follow" data-q="' + esc(q) + '">' + ICON.plus + 'Follow “' + esc(q) + '” as a topic</button>');
    });
  }

  // ---------- topics: welcome (new people) and editing ----------
  var draft = null;
  function renderTopics(welcome) {
    current = null;
    if (!draft) draft = { topics: (myTopics() || []).slice(), own: ownTopics().slice() };
    var chips = catalog().map(function (t) {
      var on = draft.topics.indexOf(t.id) !== -1;
      return '<button type="button" class="pick' + (on ? ' on' : '') + '" data-action="toggle-topic" data-id="' + esc(t.id) + '" aria-pressed="' + on + '">' + (on ? ICON.check : '') + esc(t.label) + '</button>';
    }).join('');
    var n = draft.topics.length + draft.own.length;
    app.innerHTML =
      '<div class="topbar">' + (welcome
        ? '<span class="wordmark wordmark--small">Sift</span><button type="button" class="text-btn" data-action="skip-topics">Skip</button>'
        : '<a class="back" href="#/me">' + ICON.back + 'Back</a><span class="meta">' + n + ' picked</span>') + '</div>' +
      '<div class="section">' + (welcome ? '<span class="label label--accent">Welcome</span>' : '') +
        '<h1 class="headline">What should Sift look for?</h1>' +
        '<p class="lede">' + (welcome ? 'Pick a few to start. You can change them any time in your profile.' : 'Pick a few. Each edition mixes them, so fewer topics means more of each.') + '</p></div>' +
      '<div class="picks">' + chips + '</div>' +
      '<form class="section own-form" data-form="own-topic"><label for="own-topic" class="label label--plain">Your own topics</label>' +
        '<span class="own-input"><input id="own-topic" type="text" maxlength="40" autocomplete="off" placeholder="Type a topic, like ‘Figma plugins’"><button type="submit" class="btn btn--tint">Add</button></span>' +
        (draft.own.length ? '<span class="chips">' + draft.own.map(function (w, k) {
          return '<span class="tchip own">' + esc(w) + '<button type="button" class="chip-x" data-action="remove-own" data-index="' + k + '" aria-label="Remove ' + esc(w) + '">' + ICON.x + '</button></span>';
        }).join('') + '</span>' : '') +
        '<p class="meta" style="margin:0">Sift looks these up when you open it, on Hacker News, GitHub, Mastodon and Dev.to.</p></form>' +
      '<div class="actions actions--stack">' +
        '<button type="button" class="btn btn--solid" data-action="save-topics" data-welcome="' + (welcome ? 1 : 0) + '">' + (welcome ? 'Start reading' : n ? 'Save ' + n + (n === 1 ? ' topic' : ' topics') : 'Save') + '</button>' +
        (welcome ? '<span class="meta" style="text-align:center">' + (n ? n + (n === 1 ? ' topic' : ' topics') + ' picked' : 'Nothing picked: you get the standard edition') + '</span>'
          : (myTopics() ? '<button type="button" class="text-btn" data-action="clear-topics" style="align-self:center">Go back to the standard edition</button>' : '')) +
      '</div>';
  }

  // ---------- profile ----------
  function readDays() {
    var days = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        var m = k && k.match(/^sift-read-(\d{4}-\d\d-\d\d)$/);
        if (m) { var n = (JSON.parse(localStorage.getItem(k)) || []).length; if (n) days[m[1]] = n; }
      }
    } catch (e) { /* fine */ }
    return days;
  }
  function dayOffset(date, n) { var d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function renderProfile() {
    current = null;
    var days = readDays();
    var streak = 0;
    var d = days[edition.date] ? edition.date : dayOffset(edition.date, -1);
    while (days[d]) { streak++; d = dayOffset(d, -1); }
    var week = 0;
    for (var k = 0; k < 7; k++) week += days[dayOffset(edition.date, -k)] || 0;
    var name = store('sift-name', '');
    var t = myTopics();
    var theme = store('sift-theme', 'auto');
    var themeLabel = { auto: 'Match my device', light: 'Light', dark: 'Dark' }[theme];
    app.innerHTML =
      '<div class="topbar"><a class="back" href="#/">' + ICON.back + 'Today</a><span></span></div>' +
      '<div class="profile-head">' + avatar('big') +
        '<form class="name-form" data-form="name"><label for="name" class="visually-hidden">Your name</label>' +
        '<input id="name" class="name-input" type="text" maxlength="40" autocomplete="given-name" placeholder="Your name" value="' + esc(name) + '">' +
        '<span class="meta">Only used here, to say hello</span></form></div>' +
      '<div class="tiles">' +
        '<div class="tile tile--tint"><span class="tile-n">' + streak + '</span><span class="meta">' + (streak === 1 ? 'day' : 'days') + ' in a row</span></div>' +
        '<div class="tile"><span class="tile-n">' + week + '</span><span class="meta">stories this week</span></div>' +
        '<div class="tile"><span class="tile-n">' + ideas().length + '</span><span class="meta">ideas written</span></div>' +
      '</div>' +
      '<section class="section"><div class="row-between"><span class="label label--plain">Your topics</span><a class="text-btn accent" href="#/topics">Edit</a></div>' +
        '<div class="chips">' + (t && t.length ? t.map(function (id) { return '<span class="tchip static">' + esc(topicLabel(id)) + '</span>'; }).join('') : '<span class="tchip static">Standard edition</span>') +
        ownTopics().map(function (w) { return '<span class="tchip static own">' + esc(w) + '</span>'; }).join('') + '</div></section>' +
      '<nav class="card-rows" aria-label="Your things">' +
        '<a href="#/saved"><span>Saved stories</span><span class="meta">' + savedList().length + ICON.chev + '</span></a>' +
        '<a href="#/saved"><span>Your ideas</span><span class="meta">' + ideas().length + ICON.chev + '</span></a>' +
        '<a href="#/past"><span>Past editions</span><span class="meta">' + ICON.chev + '</span></a>' +
      '</nav>' +
      '<section class="card-rows">' +
        (isComputer ? '<div class="row-switch"><span><span>Send saves to Focus</span><span class="meta">On this computer only</span></span>' +
          '<button type="button" class="switch" role="switch" aria-checked="' + onComputer + '" aria-label="Send saves to Focus" data-action="toggle-focus"><span></span></button></div>' : '') +
        '<button type="button" class="row-btn" data-action="theme"><span>Look</span><span class="meta">' + esc(themeLabel) + '</span></button>' +
      '</section>' +
      '<p class="footnote">All of this stays on this device. No account, nothing sent anywhere.<br>' +
        '<button type="button" class="text-btn" data-action="download">Download my saves and ideas</button></p>';
  }

  // ---------- past editions ----------
  function dayLabel(date) {
    return new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  function renderPast() {
    current = null;
    var rows = '';
    for (var k = 1; k <= 14; k++) {
      var d = dayOffset(edition.date, -k);
      rows += '<a href="#/past/' + d + '"><span>' + esc(dayLabel(d)) + '</span><span class="meta">' + (readDays()[d] ? readDays()[d] + ' read' : '') + ICON.chev + '</span></a>';
    }
    app.innerHTML = '<div class="topbar"><a class="back" href="#/me">' + ICON.back + 'Profile</a><span></span></div>' +
      '<h1 class="headline">Past editions</h1><nav class="card-rows">' + rows + '</nav>' +
      '<p class="footnote">The last two weeks. Days with no edition say so when you open them.</p>';
  }
  function loadPast(date) {
    if (pastCache[date]) return Promise.resolve(pastCache[date]);
    return getJSON('editions/' + date + '.json').then(function (e) { pastCache[date] = e; return e; });
  }
  function renderPastEdition(date) {
    current = null;
    app.innerHTML = '<div class="topbar"><a class="back" href="#/past">' + ICON.back + 'Past editions</a><span></span></div><p class="meta">Opening…</p>';
    loadPast(date).then(function (e) {
      if (location.hash !== '#/past/' + date) return;
      app.innerHTML = '<div class="topbar"><a class="back" href="#/past">' + ICON.back + 'Past editions</a><span></span></div>' +
        '<h1 class="headline">' + esc(e.dateLabel || dayLabel(date)) + '</h1>' +
        '<nav class="list">' + e.stories.map(function (st, i) {
          return '<a href="#/past/' + date + '/' + i + '" class="story-row"><span class="label label--accent">' + esc(KIND[st.type] || st.type) + '</span>' +
            '<span class="row-title">' + esc(st.title) + '</span><span class="meta">' + esc(st.source || '') + '</span></a>';
        }).join('') + '</nav>';
    }, function () {
      app.innerHTML = '<div class="topbar"><a class="back" href="#/past">' + ICON.back + 'Past editions</a><span></span></div><p class="meta">There\'s no edition for ' + esc(dayLabel(date)) + '.</p>';
    });
  }
  function renderPastStory(date, i) {
    loadPast(date).then(function (e) {
      var st = e.stories[i];
      if (!st) { location.hash = '#/past/' + date; return; }
      reader(st, { back: '#/past/' + date, backLabel: dayLabel(date), date: date, pos: (i + 1) + ' of ' + e.stories.length,
        prev: i > 0 ? '#/past/' + date + '/' + (i - 1) : '', next: i + 1 < e.stories.length ? '#/past/' + date + '/' + (i + 1) : '' });
      window.scrollTo(0, 0);
    }, function () { location.hash = '#/past'; });
  }

  // ---------- look: light, dark or match the device ----------
  function applyTheme() {
    var t = store('sift-theme', 'auto');
    if (t === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
  }
  applyTheme();

  // ---------- install as an app (PWA) ----------
  var installPrompt = null;
  var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installPrompt = e;
    if (edition && (location.hash || '#/') === '#/') renderToday();
  });
  window.addEventListener('appinstalled', function () { installPrompt = null; if (edition && (location.hash || '#/') === '#/') renderToday(); });

  function installCard() {
    if (standalone || store('sift-install-dismissed', false)) return '';
    if (installPrompt) {
      return '<div class="install"><div><strong>Add Sift to your home screen</strong><span class="meta">Opens like an app, works offline.</span></div>' +
        '<div class="install-actions"><button type="button" class="btn btn--solid" data-action="install">Install</button>' +
        '<button type="button" class="text-btn" data-action="dismiss-install">Not now</button></div></div>';
    }
    if (isIOS) {
      return '<div class="install"><div><strong>Add Sift to your home screen</strong><span class="meta">In Safari, tap Share, then \u201CAdd to Home Screen\u201D.</span></div>' +
        '<div class="install-actions"><button type="button" class="text-btn" data-action="dismiss-install">Got it</button></div></div>';
    }
    return '';
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* fine: site still works */ });
    });
  }

  // Swipe left or right on a story to move between stories.
  var touch = null;
  app.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1 || e.target.closest('textarea, pre, .chips')) { touch = null; return; }
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  app.addEventListener('touchend', function (e) {
    if (!touch) return;
    var m = (location.hash || '').match(/^#\/s\/(\d+)$/);
    var dx = e.changedTouches[0].clientX - touch.x;
    var dy = e.changedTouches[0].clientY - touch.y;
    touch = null;
    if (!m || Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
    var n = parseInt(m[1], 10) + (dx < 0 ? 1 : -1);
    if (n < 1) location.hash = '#/';
    else if (n > list().length) location.hash = '#/done';
    else location.hash = '#/s/' + n;
  }, { passive: true });

  // One listener for every button and form, so screens can re-render freely.
  app.addEventListener('click', function (e) {
    var sent = e.target.closest('[data-sent-idea]');
    if (sent) {
      var list = ideas(); var k = parseInt(sent.getAttribute('data-sent-idea'), 10);
      if (list[k]) { list[k].sentAt = Date.now(); save('sift-sparks', list); }
      setTimeout(function () { sent.textContent = 'Sent to Focus'; sent.classList.add('sent'); }, 0);
      return;
    }
    var b = e.target.closest('[data-action]');
    if (!b) return;
    var a = b.getAttribute('data-action');
    if (a === 'toggle-save' && current) {
      var on = toggleSave(current);
      b.outerHTML = saveButton(current);
      if (on && onComputer) openFocus(focusHref('story', storySummary(current), current, currentDate));
      if (!on && /^#\/saved\//.test(location.hash)) location.hash = '#/saved';
    } else if (a === 'install' && installPrompt) {
      installPrompt.prompt();
      installPrompt.userChoice.then(function () { installPrompt = null; renderToday(); });
    } else if (a === 'dismiss-install') {
      save('sift-install-dismissed', true);
      renderToday();
    } else if (a === 'delete-idea') {
      var all = ideas();
      all.splice(parseInt(b.getAttribute('data-index'), 10), 1);
      save('sift-sparks', all);
      renderSaved();
    } else if (a === 'filter') {
      filter = b.getAttribute('data-id') || null;
      renderToday();
    } else if (a === 'toggle-topic' && draft) {
      var id = b.getAttribute('data-id');
      var at = draft.topics.indexOf(id);
      if (at === -1) draft.topics.push(id); else draft.topics.splice(at, 1);
      renderTopics(location.hash === '#/welcome');
    } else if (a === 'remove-own' && draft) {
      draft.own.splice(parseInt(b.getAttribute('data-index'), 10), 1);
      renderTopics(location.hash === '#/welcome');
    } else if (a === 'save-topics' && draft) {
      save('sift-topics', draft.topics.length ? draft.topics : null);
      save('sift-own', draft.own);
      save('sift-welcomed', true);
      draft = null; filter = null;
      location.hash = b.getAttribute('data-welcome') === '1' ? '#/' : '#/me';
    } else if (a === 'skip-topics') {
      save('sift-welcomed', true);
      draft = null;
      location.hash = '#/';
    } else if (a === 'clear-topics') {
      save('sift-topics', null);
      draft = null; filter = null;
      location.hash = '#/me';
    } else if (a === 'search-source') {
      searchView.source = b.getAttribute('data-src') || null;
      route();
    } else if (a === 'search-sort') {
      searchView.newest = !searchView.newest;
      route();
    } else if (a === 'follow') {
      var own = ownTopics();
      var w = b.getAttribute('data-q');
      if (own.indexOf(w) === -1) { own.push(w); save('sift-own', own); }
      route();
    } else if (a === 'toggle-focus') {
      onComputer = !onComputer;
      save('sift-focus-off', !onComputer);
      renderProfile();
    } else if (a === 'theme') {
      var order = ['auto', 'light', 'dark'];
      save('sift-theme', order[(order.indexOf(store('sift-theme', 'auto')) + 1) % 3]);
      applyTheme();
      renderProfile();
    } else if (a === 'download') {
      var data = { from: 'Sift', at: new Date().toISOString(), saved: savedList(), ideas: ideas(), topics: myTopics(), ownTopics: ownTopics() };
      var link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      link.download = 'sift-saves-' + edition.date + '.json';
      document.body.appendChild(link); link.click(); link.remove();
    } else if (a === 'copy-ideas') {
      var text = ideas().map(function (x) { return '- ' + x.text + (x.from ? ' (from: ' + x.from + ')' : ''); }).join('\n');
      try {
        navigator.clipboard.writeText(text).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Copy failed'; });
      } catch (err) { b.textContent = 'Copy failed'; }
    }
  });
  app.addEventListener('change', function (e) {
    if (e.target.id === 'name') { save('sift-name', e.target.value.trim()); renderProfile(); }
  });
  app.addEventListener('submit', function (e) {
    var f = e.target;
    var kind = f.getAttribute('data-form');
    if (kind === 'search') {
      e.preventDefault();
      var q = f.querySelector('input').value.trim();
      if (!q) return;
      var recent = store('sift-searches', []).filter(function (x) { return x.toLowerCase() !== q.toLowerCase(); });
      recent.unshift(q);
      save('sift-searches', recent.slice(0, 6));
      searchView.source = null;
      location.hash = '#/search/' + encodeURIComponent(q);
      return;
    }
    if (kind === 'own-topic' && draft) {
      e.preventDefault();
      var w = f.querySelector('input').value.trim().replace(/\s+/g, ' ');
      if (w && draft.own.length < 5 && draft.own.every(function (x) { return x.toLowerCase() !== w.toLowerCase(); })) draft.own.push(w);
      renderTopics(location.hash === '#/welcome');
      var box = document.getElementById('own-topic');
      if (box) box.focus();
      return;
    }
    if (kind === 'name') {
      e.preventDefault();
      save('sift-name', f.querySelector('input').value.trim());
      renderProfile();
      return;
    }
    if (kind !== 'idea') return;
    e.preventDefault();
    var box = f.querySelector('textarea');
    var t = box.value.trim();
    if (!t) { box.focus(); return; }
    addIdea(t, current);
    box.value = '';
    if (onComputer) {
      var mine = ideas(); mine[mine.length - 1].sentAt = Date.now(); save('sift-sparks', mine);
      openFocus(focusHref('idea', t, current, currentDate));
    }
    if (location.hash === '#/saved') { renderSaved(); return; }
    var note = f.querySelector('.idea-saved');
    if (note) {
      note.innerHTML = ICON.check + (onComputer ? ' Saved and sent to Focus' : ' Saved to your ideas');
      note.hidden = false;
      clearTimeout(note._t);
      note._t = setTimeout(function () { note.hidden = true; }, 2500);
    }
  });

  // ---------- loading the edition ----------
  // GitHub rebuilds the site every time the edition or the app changes; for a minute or so
  // the file can be missing. So: try a few times, then use the last edition this phone saw.
  var started = false;
  function start(data, stale) {
    edition = data;
    if (!started) {
      started = true;
      // New people see the topic picker once. Anyone who has used Sift before skips it.
      if (!store('sift-welcomed', false)) {
        var used = store('sift-saved', []).length || store('sift-sparks', []).length || store('sift-install-dismissed', false) || Object.keys(readDays()).length;
        save('sift-welcomed', true);
        if (!used && (location.hash || '#/') === '#/') location.hash = '#/welcome';
      }
      window.addEventListener('hashchange', function () { if (location.hash !== '#/welcome' && location.hash !== '#/topics') draft = null; safeRoute(); });
    }
    safeRoute();
  }
  // A screen that breaks shows a way back instead of a blank page.
  function safeRoute() {
    try { route(); }
    catch (err) {
      console.error(err);
      app.innerHTML = '<p class="error">Something went wrong on this screen.</p>' +
        '<a class="btn btn--solid" href="#/" style="flex:none">Back to today</a>';
    }
  }
  function loadEdition(attempt, quiet) {
    fetch('editions/latest.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) {
        if (!data || !data.stories || !data.stories.length) throw new Error('empty');
        try { localStorage.setItem('sift-last-edition', JSON.stringify(data)); } catch (e) { /* full: fine */ }
        var changed = !edition || edition.date !== data.date || edition.generatedAt !== data.generatedAt;
        if (!started || changed) start(data);
      })
      .catch(function () {
        // Show the last edition this phone saw straight away, and keep trying quietly.
        var last = store('sift-last-edition', null);
        if (!started && last && last.stories && last.stories.length) start(last);
        if (attempt < 3) { setTimeout(function () { loadEdition(attempt + 1, quiet); }, [2000, 5000, 10000][attempt]); return; }
        if (quiet || started) return;
        app.innerHTML = '<p class="error">Sift couldn\'t reach today\'s edition.</p>' +
          '<button type="button" class="btn btn--solid" data-action="retry" style="flex:none">Try again</button>';
      });
  }
  app.addEventListener('click', function (e) {
    if (e.target.closest('[data-action="retry"]')) { app.innerHTML = '<p class="loading">Loading today\'s edition…</p>'; loadEdition(0); }
  });
  // Coming back online, or back to Sift after a while: check for a newer edition.
  window.addEventListener('online', function () { loadEdition(0, started); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && edition && /^#\/?$/.test(location.hash || '#/')) loadEdition(0, true);
  });
  loadEdition(0);
})();
