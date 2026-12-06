// Sift: builds today's edition. No AI, no API keys, free to run.
//
// 1. Gathers fresh posts from Hacker News, Reddit, GitHub, Bluesky, Mastodon, Lobsters, Dev.to and design blogs.
// 2. Ranks them with simple, editable rules (see TASTE below).
// 3. Picks a flexible number of cards (up to 12): things shipped with Claude, builds, debates,
//    "steal this", news and one wildcard. Quiet days are shorter, busy days longer.
// 4. Adds real words from real people: the author's own description and top comments.
// 5. Writes editions/latest.json and editions/YYYY-MM-DD.json.
//
// Run:  node scripts/build-edition.mjs
// Optional env: GITHUB_TOKEN, BSKY_HANDLE + BSKY_APP_PASSWORD, SIFT_TZ, DRY_RUN=1, MOCK=path/to/candidates.json

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDITIONS = path.join(ROOT, 'editions');
const TZ = process.env.SIFT_TZ || 'Africa/Addis_Ababa';
const MOCK = process.env.MOCK;
const UA = 'SiftDigest/1.0 (personal daily reader)';
const NOW = Date.now();
const HOURS = (h) => h * 3600 * 1000;

// =====================================================================
// TASTE: edit these to tune what Sift picks.
// =====================================================================
// Your main topic: AI design tools. Stories that match TOPIC get picked first in every slot except the wildcard.
const TOPIC = /\b(figma|stitch|claude design|framer|canva|v0|lovable|bolt\.new|uizard|relume|penpot|magic patterns|galileo|design (agent|tool|system|skill)s?|ai design|ai[- ]native design|vibe ?design|vibe ?cod|design[- ]to[- ]code|ui generat|prompt[- ]to[- ](ui|prototype|app)|prototyp|mcp|impeccable|design\.md|figma make|figcraft|lottie|design engineer)/i;

const SUBREDDITS = ['FigmaDesign', 'UI_Design', 'UXDesign', 'ClaudeAI', 'vibecoding', 'SideProject'];
const RSS_FEEDS = [
  // [name, url, role]  role: steal | news | wildcard | any
  ['Smashing Magazine', 'https://www.smashingmagazine.com/feed/', 'steal'],
  ['CSS-Tricks', 'https://css-tricks.com/feed/', 'steal'],
  ['Nielsen Norman Group', 'https://www.nngroup.com/feed/rss/', 'steal'],
  ['UX Collective', 'https://uxdesign.cc/feed', 'steal'],
  ['Simon Willison', 'https://simonwillison.net/atom/everything/', 'steal'],
  ['Figma Blog', 'https://www.figma.com/blog/feed/atom.xml', 'news'],
  ['HeyDesigner', 'https://heydesigner.com/feed/', 'steal'],
  ['Latent Space', 'https://www.latent.space/feed', 'any'],
  ['Sidebar', 'https://sidebar.io/feed.xml', 'any'],
  ['The Verge', 'https://www.theverge.com/rss/index.xml', 'news'],
  ['Codrops', 'https://tympanus.net/codrops/feed/', 'steal'],
  ['Product Hunt', 'https://www.producthunt.com/feed', 'news'],
  ['The Verge AI', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', 'news'],
  ['I Love Typography', 'https://ilovetypography.com/feed/', 'steal'],
  ['Medium: UX research', 'https://medium.com/feed/tag/ux-research', 'steal'],
  ['Medium: design systems', 'https://medium.com/feed/tag/design-systems', 'steal'],
  ['Colossal', 'https://www.thisiscolossal.com/feed/', 'wildcard'],
  ['Atlas Obscura', 'https://www.atlasobscura.com/feeds/latest', 'wildcard']
];
const BSKY_QUERIES = ['claude design', 'claude figma', 'claude code design', 'figma ai', 'google stitch', 'vibe design',
  'figma', 'ux design', 'ux research', 'design system', 'claude code', 'css', 'typography', 'accessibility'];

// Topics people can pick in Sift. The daily edition (`stories`) stays on AI design tools; each other topic
// gets a few extra cards (`more`), and every card says which topics it fits. Sift on the device mixes them.
//   hn: extra Hacker News searches   gh: GitHub searches   masto: Mastodon hashtags   devto: Dev.to tags
const TOPICS = [
  { id: 'ai-design', label: 'AI design tools', re: TOPIC },
  { id: 'claude', label: 'Built with Claude', re: /\bclaude\b|anthropic|\bmcp\b/i, masto: ['claude', 'claudecode'], devto: ['claude'] },
  { id: 'ux-research', label: 'UX research', re: /\b(ux research|user research|usability|user interviews?|user testing|surveys?|personas?|journey map|card sort|a\/b test|research ?ops|ux metrics)\b/i,
    hn: ['user research', 'usability'], masto: ['uxresearch', 'ux'], devto: ['ux'] },
  { id: 'ui-craft', label: 'UI craft', re: /\b(ui design|user interface|interaction design|micro-?interactions?|dark mode|visual design|icon (set|design)|ui patterns?|onboarding flow|empty states?|ux design|ui\/ux|ux\/ui|interfaces?)\b/i,
    hn: ['ui design', 'interface design'], masto: ['uidesign', 'uxdesign'], devto: ['design'] },
  { id: 'design-systems', label: 'Design systems', re: /\b(design systems?|design tokens?|component librar(y|ies)|storybook|figma variables)\b/i,
    hn: ['design system'], gh: ['design tokens'], masto: ['designsystems'], devto: ['designsystem'] },
  { id: 'frontend', label: 'Front-end', re: /\b(css|html|javascript|typescript|react|svelte|vue|astro|tailwind|web components?|frontend|front-end|view transitions?)\b/i,
    hn: ['css'], masto: ['css', 'webdev'], devto: ['css', 'frontend'] },
  { id: 'motion', label: 'Motion and 3D', re: /\b(animations?|motion design|lottie|rive|after effects|3d|blender|three\.js|threejs|webgl|webgpu|shaders?|spline)\b/i,
    hn: ['animation', 'webgl'], masto: ['motiondesign', 'blender', 'threejs'], devto: ['threejs', 'animation'] },
  { id: 'typography', label: 'Typography', re: /\b(typograph\w*|typefaces?|fonts?|lettering|type design|variable fonts?|kerning)\b/i,
    hn: ['typography', 'font'], masto: ['typography', 'fonts'] },
  { id: 'accessibility', label: 'Accessibility', re: /\b(accessib\w*|a11y|wcag|screen readers?|aria|inclusive design|color contrast)\b/i,
    hn: ['accessibility'], masto: ['a11y', 'accessibility'], devto: ['a11y', 'accessibility'] },
  { id: 'product', label: 'Product and startups', re: /\b(product managers?|product management|startups?|founders?|pricing|onboarding|retention|product hunt|indie hackers?|bootstrapp\w*)\b/i,
    hn: ['startup'], devto: ['startup'] },
  { id: 'ai-news', label: 'AI news', re: /\b(openai|anthropic|gemini|gpt-?\d|llms?|language models?|deepmind|mistral|llama|ai models?|ai agents?|coding agents?)\b/i,
    hn: ['llm', 'openai', 'anthropic'], devto: ['ai'] },
  { id: 'dev-tools', label: 'Dev tools', re: /\b(cli|terminal|editors?|vs ?code|neovim|git|devtools?|compilers?|debugg\w*|ide|zed)\b/i,
    devto: ['productivity', 'tooling'] }
];
const MORE_PER_TOPIC = 4;

const BOOST_CLAUDE = /\bclaude\b|anthropic|\bmcp\b/i;
const BOOST_DESIGN = /\b(design|designer|ux|ui|figma|typograph|font|color|colour|interface|prototype|accessib|animation|css|layout|icon)/i;
const BUILD_WORDS = /\b(i built|i made|i shipped|we built|we shipped|i created|made a|built a|built an|shipped (my|a|an)|my side project|introducing|launch(ed|ing)? my)\b/i;
const STEAL_WORDS = /\b(how to|how i|how we|guide|tips (for|on|to)|\d+ tips|pattern|technique|lessons?|learned|prompt|tutorial|checklist|tricks? (for|to)|ways to|why you should|best practice|cheat ?sheet|explained)\b/i;
const NEWS_WORDS = /\b(launch|launches|announce|announces|released?|releases|introduc|now (available|supports|lets)|update|rolls out|open[- ]sources?|acquir)/i;
const NEWS_TOPICS = /\b(figma|apple|google|adobe|framer|canva|anthropic|claude|openai|browser|safari|chrome|firefox|css|design|github|android|ios|ai)\b/i;
const WILD_WORDS = /\b(science|space|nasa|planets?|art|artists?|history|historic|ancient|archaeolog\w*|nature|animals?|birds?|ocean|music|museum|photos?|photograph\w*|physics|biology|maps?|architecture|sculpt\w*|painting|cooking|food|bridge|forest|volcano|telescope|microscop\w*)\b/i;
const NOT_WILD = /\b(ai|llm|gpt|claude|startup|saas|api|javascript|python|rust)\b/i;
const DEBATE_HINTS = /\b(disagree|but|however|not sure|on the other hand|i think|actually|wrong|problem|counter|instead|unless|depends)\b/gi;
// Skip outrage, drama and hype.
const BLOCK = /\b(ice agents?|immigration|deport\w*|police|protest\w*|trump|biden|election|democrat|republican|senate|congress|israel|gaza|ukraine|russia|war\b|killed|murder|shooting|layoffs?|fired|lawsuit|sues|crypto|bitcoin|ethereum|nft|memecoin|porn|nsfw|scam)\b/i;

const TECH = [
  'Claude Code', 'Claude', 'MCP', 'ChatGPT', 'GPT', 'Gemini', 'Llama', 'Ollama', 'Figma', 'Framer', 'Blender',
  'React', 'Next.js', 'Svelte', 'Vue', 'Astro', 'Tailwind', 'Three.js', 'WebGL', 'WebGPU',
  'TypeScript', 'JavaScript', 'Python', 'Rust', 'Swift', 'SwiftUI', 'Kotlin', 'Flutter',
  'SQLite', 'Postgres', 'Supabase', 'Firebase', 'Cloudflare', 'Raspberry Pi', 'Arduino', 'ESP32'
];

// =====================================================================
// helpers
// =====================================================================
async function get(url, { json = true, headers = {}, timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`${res.status}`);
    return json ? await res.json() : await res.text();
  } finally {
    clearTimeout(t);
  }
}

function decode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;|&#8217;|&rsquo;/g, "'").replace(/&#8216;|&lsquo;/g, "'")
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"').replace(/&#8230;|&hellip;/g, '…')
    .replace(/&#8211;|&ndash;/g, '-').replace(/&#8212;|&mdash;/g, ', ')
    .replace(/&#x2F;/g, '/').replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function clean(html, max = 400, paras = false) {
  let s = String(html || '');
  if (paras) s = s.replace(/<\/?p[^>]*>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n');
  let text = decode(s.replace(/<[^>]+>/g, ' ')).replace(/<[^>]+>/g, ' ');
  text = paras
    ? text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n')
    : text.replace(/\s+/g, ' ').trim();
  return cut(text.replace(/\s+—\s+/g, ', '), max);
}

// Markdown (Reddit posts, READMEs) to plain paragraphs.
function unmark(md) {
  return String(md || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/^\s*>\s?/gm, '');
}

function cut(text, max) {
  if (!text || text.length <= max) return text || '';
  const s = text.slice(0, max - 1);
  const end = Math.max(s.lastIndexOf('. '), s.lastIndexOf('! '), s.lastIndexOf('? '));
  if (end > max * 0.6) return s.slice(0, end + 1);
  return s.slice(0, s.lastIndexOf(' ')) + '…';
}

function shortTitle(t, max = 48) {
  if (t.length <= max) return t;
  const s = t.slice(0, max - 1);
  return s.slice(0, s.lastIndexOf(' ')).replace(/[,:;\-]$/, '') + '…';
}

function tidyTitle(t) {
  return decode(t)
    .replace(/^(show|launch|ask|tell) hn:\s*/i, '')
    .replace(/^\[[^\]]+\]\s*/, '')
    .replace(/\s+[-|]\s+(reddit|youtube)$/i, '')
    .replace(/\s+—\s+/g, ': ')
    .trim();
}

function normUrl(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'ref', 'source'].forEach((k) => x.searchParams.delete(k));
    return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/$/, '') + x.search).toLowerCase();
  } catch {
    return String(u || '').toLowerCase();
  }
}

function blob(c) {
  return `${c.title} ${c.text || ''}`;
}

async function safe(name, fn) {
  try {
    const items = await fn();
    console.log(`  ${name}: ${items.length}`);
    return items;
  } catch (e) {
    console.log(`  ${name}: skipped (${e.message})`);
    return [];
  }
}

// =====================================================================
// gatherers
// =====================================================================
async function hackerNews() {
  const since = Math.floor((NOW - HOURS(36)) / 1000);
  const base = 'https://hn.algolia.com/api/v1/search_by_date?hitsPerPage=50&numericFilters=';
  const lists = await Promise.all([
    get(`${base}created_at_i>${since},points>80&tags=story`),
    get(`${base}created_at_i>${since},points>20&tags=show_hn`),
    get(`${base}created_at_i>${since},points>15&tags=story&query=claude`),
    get(`${base}created_at_i>${since},points>10&tags=story&query=figma`),
    get(`${base}created_at_i>${since},points>10&tags=story&query=design`),
    ...TOPICS.flatMap((t) => t.hn || []).map((q) => get(`${base}created_at_i>${since},points>10&tags=story&query=${encodeURIComponent(q)}`).catch(() => ({ hits: [] })))
  ]);
  const seen = new Set();
  return lists.flatMap((l) => l.hits)
    .filter((h) => !seen.has(h.objectID) && seen.add(h.objectID))
    .map((h) => ({
      kind: 'hn',
      id: h.objectID,
      source: 'Hacker News',
      title: h.title,
      url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
      discussion: `https://news.ycombinator.com/item?id=${h.objectID}`,
      author: h.author,
      score: h.points || 0,
      comments: h.num_comments || 0,
      text: clean(h.story_text, 3000, true),
      isShow: (h._tags || []).includes('show_hn')
    }));
}

async function reddit() {
  const out = [];
  for (const sub of SUBREDDITS) {
    try {
      const data = await get(`https://www.reddit.com/r/${sub}/top.json?t=day&limit=12`);
      for (const { data: p } of data.data.children) {
        if (p.stickied || p.over_18) continue;
        out.push({
          kind: 'reddit',
          id: p.id,
          source: `r/${sub}`,
          title: p.title,
          url: p.is_self ? `https://www.reddit.com${p.permalink}` : p.url,
          discussion: `https://www.reddit.com${p.permalink}`,
          author: p.author,
          score: p.score || 0,
          comments: p.num_comments || 0,
          text: clean(unmark(p.selftext), 3000, true),
          flair: p.link_flair_text || ''
        });
      }
    } catch (e) {
      console.log(`    r/${sub} skipped (${e.message})`);
    }
  }
  return out;
}

async function github() {
  const since = new Date(NOW - HOURS(24 * 7)).toISOString().slice(0, 10);
  const headers = { Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const queries = [`figma mcp created:>${since}`, `claude figma created:>${since}`, `design skill created:>${since}`, `ai design created:>${since}`, `claude design created:>${since}`,
    ...TOPICS.flatMap((t) => t.gh || []).map((q) => `${q} created:>${since}`)];
  const out = [];
  for (const q of queries) {
    const data = await get(`https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=10`, { headers });
    for (const r of data.items || []) {
      if (r.stargazers_count < 25 || !r.description) continue;
      out.push({
        kind: 'github',
        id: r.full_name,
        source: 'GitHub',
        title: r.name.replace(/[-_]/g, ' '),
        repo: r.full_name,
        url: r.html_url,
        author: r.owner && r.owner.login,
        score: r.stargazers_count,
        text: clean(r.description, 300),
        language: r.language || undefined,
        isBuild: true
      });
    }
  }
  return out;
}

async function bluesky() {
  let headers = {};
  let host = 'https://public.api.bsky.app';
  if (process.env.BSKY_HANDLE && process.env.BSKY_APP_PASSWORD) {
    const res = await fetch('https://bsky.social/xrpc/com.atproto.server.createSession', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: process.env.BSKY_HANDLE, password: process.env.BSKY_APP_PASSWORD })
    });
    if (!res.ok) throw new Error(`login ${res.status}`);
    headers = { Authorization: `Bearer ${(await res.json()).accessJwt}` };
    host = 'https://bsky.social';
  }
  const since = new Date(NOW - HOURS(36)).toISOString();
  const out = [];
  for (const q of BSKY_QUERIES) {
    const data = await get(`${host}/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(q)}&sort=top&limit=20&since=${since}`, { headers });
    for (const p of data.posts || []) {
      const likes = p.likeCount || 0;
      const text = clean(p.record && p.record.text, 500);
      if (likes < 15 || text.length < 60) continue;
      out.push({
        kind: 'bsky',
        id: p.uri,
        source: 'Bluesky',
        title: cut(text.split(/(?<=[.!?])\s/)[0], 90),
        url: `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split('/').pop()}`,
        author: p.author.displayName || p.author.handle,
        score: likes,
        comments: p.replyCount || 0,
        text,
        isPost: true
      });
    }
  }
  return out;
}

// Mastodon: public hashtag timelines and today's trending posts on mastodon.social. No sign-up.
async function mastodon() {
  const host = 'https://mastodon.social';
  const tags = [...new Set(['figma', ...TOPICS.flatMap((t) => t.masto || [])])];
  const lists = await Promise.all([
    ...tags.map((t) => get(`${host}/api/v1/timelines/tag/${encodeURIComponent(t)}?limit=40`).catch(() => []))
  ]);
  const seen = new Set();
  const out = [];
  for (const p of lists.flat()) {
    if (!p || !p.id || seen.has(p.url) || p.sensitive || p.reblog || p.in_reply_to_id || p.spoiler_text) continue;
    seen.add(p.url);
    if (NOW - Date.parse(p.created_at) > HOURS(48)) continue;
    const text = clean(p.content, 600, true).replace(/#\s+(\w)/g, '#$1');
    if (/^RE:|^@/i.test(text)) continue;
    const likes = (p.favourites_count || 0) + (p.reblogs_count || 0);
    if (likes < 8 || text.length < 80) continue;
    const link = p.card && p.card.url && /^https?:/.test(p.card.url) ? p.card.url : '';
    out.push({
      kind: 'masto',
      id: p.uri,
      source: 'Mastodon',
      title: cut(text.split(/(?<=[.!?])\s/)[0].replace(/#(\w)/g, '$1').trim(), 90),
      url: p.url,
      link,
      author: (p.account && (p.account.display_name || p.account.acct)) || undefined,
      score: likes,
      comments: p.replies_count || 0,
      text,
      isPost: true
    });
  }
  return out;
}

// Lobsters: a small, careful link site for programmers, with good comments.
async function lobsters() {
  const data = await get('https://lobste.rs/hottest.json');
  return (data || []).map((x) => ({
    kind: 'lobsters',
    id: x.short_id,
    source: 'Lobsters',
    title: x.title,
    url: x.url || x.short_id_url,
    discussion: x.short_id_url,
    author: typeof x.submitter_user === 'string' ? x.submitter_user : x.submitter_user && x.submitter_user.username,
    score: x.score || 0,
    comments: x.comment_count || 0,
    text: clean(x.description, 3000, true),
    tags: x.tags || []
  }));
}

// Dev.to: articles people liked most in the last two days, by tag.
async function devto() {
  const tags = [...new Set(['figma', ...TOPICS.flatMap((t) => t.devto || [])])];
  const out = [];
  const seen = new Set();
  for (const tag of tags) {
    try {
      // Dev.to allows only a few requests a second: wait between tags, and once more if it says slow down.
      await new Promise((r) => setTimeout(r, 1500));
      const url = `https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&top=2&per_page=12`;
      const list = await get(url).catch(async (e) => {
        if (!/429/.test(e.message)) throw e;
        await new Promise((r) => setTimeout(r, 5000));
        return get(url);
      });
      for (const a of list || []) {
        if (seen.has(a.id) || (a.positive_reactions_count || 0) < 10) continue;
        seen.add(a.id);
        out.push({
          kind: 'devto',
          id: String(a.id),
          source: 'Dev.to',
          role: 'steal',
          title: a.title,
          url: a.url,
          discussion: a.url,
          author: a.user && a.user.name,
          score: a.positive_reactions_count || 0,
          comments: a.comments_count || 0,
          text: clean(a.description, 400)
        });
      }
    } catch (e) {
      console.log(`    dev.to #${tag} skipped (${e.message})`);
    }
  }
  return out;
}

function parseFeed(name, role, xml) {
  const blocks = xml.match(/<item[\s\S]*?<\/item>/g) || xml.match(/<entry[\s\S]*?<\/entry>/g) || [];
  const pick = (b, tag) => {
    const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
    return m ? m[1] : '';
  };
  return blocks.map((b, i) => {
    let link = clean(pick(b, 'link'), 500);
    if (!link) {
      const m = b.match(/<link[^>]*href="([^"]+)"/);
      link = m ? m[1] : '';
    }
    const date = Date.parse(clean(pick(b, 'pubDate') || pick(b, 'published') || pick(b, 'updated') || pick(b, 'dc:date'), 60));
    return {
      kind: 'feed',
      id: link,
      source: name,
      role,
      title: clean(pick(b, 'title'), 200),
      url: link,
      author: clean(pick(b, 'dc:creator') || pick(b, 'name'), 60) || undefined,
      date,
      score: 10 - i,
      text: clean(pick(b, 'description') || pick(b, 'summary') || pick(b, 'content'), 600)
    };
  }).filter((x) => x.title && /^https?:/.test(x.url) && (!x.date || NOW - x.date < HOURS(60))).slice(0, 6);
}

async function feeds() {
  const all = await Promise.all(RSS_FEEDS.map(async ([name, url, role]) => {
    try {
      return parseFeed(name, role, await get(url, { json: false }));
    } catch (e) {
      console.log(`    ${name} skipped (${e.message})`);
      return [];
    }
  }));
  return all.flat();
}

// =====================================================================
// enrichment: real words from real people
// =====================================================================
async function commentsFor(c, n = 8) {
  if (MOCK) return c.topComments || [];
  try {
    if (c.kind === 'hn') {
      const item = await get(`https://hn.algolia.com/api/v1/items/${c.id}`);
      return (item.children || []).filter((x) => x.text && x.author)
        .slice(0, n).map((x) => ({ text: clean(x.text, 700, true), author: x.author }));
    }
    if (c.kind === 'lobsters') {
      const item = await get(`https://lobste.rs/s/${c.id}.json`);
      return (item.comments || []).filter((x) => x.comment && (x.depth || 0) === 0 && !x.is_deleted)
        .slice(0, n).map((x) => ({ text: clean(x.comment, 700, true), author: typeof x.commenting_user === 'string' ? x.commenting_user : (x.commenting_user && x.commenting_user.username) || '' }));
    }
    if (c.kind === 'reddit') {
      const data = await get(`https://www.reddit.com/comments/${c.id}.json?sort=top&limit=${n}`);
      return (data[1].data.children || []).map((x) => x.data)
        .filter((x) => x.body && x.author && x.author !== 'AutoModerator' && !x.stickied)
        .slice(0, n).map((x) => ({ text: clean(unmark(x.body), 700, true), author: x.author }));
    }
  } catch { /* fine */ }
  return [];
}

async function pageDescription(url) {
  if (MOCK || !url || /news\.ycombinator|reddit\.com|bsky\.app|mastodon\.social|lobste\.rs|dev\.to/.test(url)) return '';
  try {
    const html = (await get(url, { json: false, timeout: 10000 })).slice(0, 300000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:description|description|twitter:description)["'][^>]*content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:description|description)["']/i);
    return m ? clean(m[1], 300) : '';
  } catch {
    return '';
  }
}

function goodQuote(comments, avoid = []) {
  const used = new Set(avoid);
  const c = comments.find((x) => !used.has(x.text) && x.text.length >= 50 && x.text.length <= 600 && !/^(this|nice|cool|great|wow)[.!]*$/i.test(x.text));
  return c ? { text: cut(c.text, 240), author: c.author } : null;
}

async function readmeIntro(repo) {
  if (MOCK || !repo) return '';
  try {
    const headers = { Accept: 'application/vnd.github.raw' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const md = await get(`https://api.github.com/repos/${repo}/readme`, { json: false, headers });
    const paras = unmark(md).split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length > 60 && !/^(install|npm |pip |brew |git clone|license|copyright)/i.test(p));
    return cut(paras.slice(0, 3).join('\n\n'), 900);
  } catch {
    return '';
  }
}

function conversation(comments, skip = []) {
  const used = new Set(skip.map((x) => x.text));
  return comments
    .filter((x) => !used.has(x.text) && x.text.length >= 40 && !/^(this|nice|cool|great|wow|thanks)[.!]*$/i.test(x.text))
    .slice(0, 6)
    .map((x) => ({ text: cut(x.text, 600), author: x.author }));
}

function madeWith(c) {
  const t = blob(c);
  let found = TECH.filter((k) => new RegExp(`(^|[^A-Za-z])${k.replace(/[.+]/g, '\\$&')}([^A-Za-z]|$)`, 'i').test(t));
  if (found.includes('Claude Code')) found = found.filter((k) => k !== 'Claude');
  if (found.includes('SwiftUI')) found = found.filter((k) => k !== 'Swift');
  if (c.language && !found.includes(c.language)) found.push(c.language);
  return found.slice(0, 4);
}

function signals(c) {
  const s = [];
  if (c.kind === 'hn') { if (c.isShow) s.push('Show HN'); s.push(`${c.score} points`, `${c.comments} comments`); }
  else if (c.kind === 'reddit') s.push(`${c.score} upvotes`, `${c.comments} comments`);
  else if (c.kind === 'github') s.push(`${c.score} stars this week`);
  else if (c.kind === 'bsky') s.push(`${c.score} likes`);
  else if (c.kind === 'masto') s.push(`${c.score} boosts and favourites`);
  else if (c.kind === 'lobsters') s.push(`${c.score} votes`, `${c.comments} comments`);
  else if (c.kind === 'devto') s.push(`${c.score} reactions`, `${c.comments} comments`);
  else s.push(`New from ${c.source}`);
  if (BOOST_CLAUDE.test(blob(c))) s.push('Mentions Claude');
  return s;
}

// =====================================================================
// ranking and picking
// =====================================================================
function percentiles(pool) {
  const bySource = {};
  pool.forEach((c) => (bySource[c.source] = bySource[c.source] || []).push(c));
  for (const list of Object.values(bySource)) {
    list.sort((a, b) => a.score + (a.comments || 0) * 0.5 - (b.score + (b.comments || 0) * 0.5));
    list.forEach((c, i) => (c.pct = list.length > 1 ? i / (list.length - 1) : 0.5));
  }
  // Blog posts have no votes, so they start in the middle instead of on top.
  pool.forEach((c) => { if (c.kind === 'feed') c.pct = 0.4; });
  // Dev.to and Mastodon have many small posts: their best one isn't as strong as the best on Hacker News.
  pool.forEach((c) => { if (c.kind === 'devto' || c.kind === 'masto') c.pct *= 0.6; });
}

function base(c) {
  let v = c.pct || 0;
  if (TOPIC.test(blob(c))) v += 0.6;
  if (BOOST_CLAUDE.test(blob(c))) v += 0.35;
  if (BOOST_DESIGN.test(blob(c))) v += 0.2;
  if ((c.text || '').length > 80) v += 0.1;
  return v;
}

const CLAUDE_BUILD = /\b(built|made|shipped|coded|wrote)( (it|this|an? [a-z]+))? (with|using|in) claude\b|\bclaude code\b|\bwith claude\b|\bvia claude\b|\bclaude[- ]built\b/i;
function isClaudeBuild(c) {
  return /built with claude|showcase/i.test(c.flair || '')
    || (isBuild(c) && BOOST_CLAUDE.test(blob(c)))
    || CLAUDE_BUILD.test(blob(c));
}

function isBuild(c) {
  return c.isShow || c.isBuild || BUILD_WORDS.test(blob(c)) || /showcase|project|i made/i.test(c.flair || '') || c.source === 'r/SideProject';
}

// perSource limits how many picks in the same group (e.g. today's builds) come from one site.
function pickBest(pool, used, test, scoreFn = base, perSource = 9, group = []) {
  const counts = {};
  group.forEach((c) => (counts[c.source] = (counts[c.source] || 0) + 1));
  return pool
    .filter((c) => !used.has(c) && test(c) && (counts[c.source] || 0) < perSource)
    .sort((a, b) => scoreFn(b) - scoreFn(a))[0];
}

// Try your topic first; fall back to anything good if today has nothing on it.
function pickTopic(pool, used, test, scoreFn, perSource, group) {
  return pickBest(pool, used, (c) => test(c) && TOPIC.test(blob(c)), scoreFn, perSource, group)
    || pickBest(pool, used, test, scoreFn, perSource, group);
}

function words(t) {
  return new Set(t.toLowerCase().match(/[a-z]{4,}/g) || []);
}

function debateViews(comments) {
  const pool = comments.filter((x) => x.text.length >= 60);
  if (pool.length < 3) return null;
  const first = pool[0];
  const fw = words(first.text);
  const second = pool.slice(1).map((x) => {
    const w = words(x.text);
    const overlap = [...w].filter((k) => fw.has(k)).length / Math.max(1, w.size);
    const hints = (x.text.match(DEBATE_HINTS) || []).length;
    return { x, v: hints - overlap * 4 };
  }).sort((a, b) => b.v - a.v)[0].x;
  const third = pool.find((x) => x !== first && x !== second);
  return [first, second, third].map((x) => ({ text: cut(x.text, 500), author: x.author }));
}

// =====================================================================
// memory of recent editions (no repeats)
// =====================================================================
async function recentUrls() {
  const urls = new Set();
  try {
    const files = (await readdir(EDITIONS)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(-7);
    for (const f of files) {
      const e = JSON.parse(await readFile(path.join(EDITIONS, f), 'utf8'));
      [...(e.stories || []), ...(e.more || [])].forEach((s) => s.url && urls.add(normUrl(s.url)));
    }
  } catch { /* first run */ }
  return urls;
}

async function lastEdition() {
  try {
    const e = JSON.parse(await readFile(path.join(EDITIONS, 'latest.json'), 'utf8'));
    return { n: e.edition || 0, date: e.date };
  } catch {
    return { n: 0, date: null };
  }
}

// =====================================================================
// cards
// =====================================================================
function minutesFor(story) {
  const n = JSON.stringify(story).split(/\s+/).length;
  return Math.max(1, Math.round(n / 180));
}

async function buildCard(c, lead) {
  const [desc, comments, readme] = await Promise.all([
    c.kind === 'feed' || !c.text ? pageDescription(c.url) : '',
    commentsFor(c),
    c.kind === 'github' ? readmeIntro(c.repo) : ''
  ]);
  const body = readme || c.text || desc;
  const story = {
    type: 'build',
    title: tidyTitle(c.title),
    byline: c.author || undefined,
    body: cut(body, 3000) || undefined,
    made: madeWith({ ...c, text: `${c.text || ''} ${desc} ${readme}` }),
    discussion: conversation(comments),
    discussionUrl: c.discussion,
    signals: signals(c)
  };
  if (c.kind === 'github') story.title = `${c.repo.split('/')[1]}: ${c.text}`.replace(/\.$/, '');
  if (lead) story.dek = cut((desc || c.text || readme || '').split('\n')[0], 110) || undefined;
  return story;
}

async function debateCard(c) {
  const comments = await commentsFor(c, 14);
  const views = debateViews(comments);
  if (!views) return null;
  const desc = c.text || (await pageDescription(c.url));
  return {
    type: 'debate',
    title: tidyTitle(c.title),
    body: cut(desc, 1500) || undefined,
    views,
    discussion: conversation(comments, views).slice(0, 4),
    discussionUrl: c.discussion,
    signals: signals(c),
    url: c.url
  };
}

async function simpleCard(type, c) {
  const page = await pageDescription(c.url);
  // Articles from other sites: their own summary, not the full piece (that would be republishing it).
  const body = c.kind === 'feed' ? [page, c.text].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n\n') : (c.text || page);
  const comments = c.kind === 'hn' || c.kind === 'reddit' || c.kind === 'lobsters' ? await commentsFor(c) : [];
  return {
    type,
    title: tidyTitle(c.title),
    byline: c.author || undefined,
    body: cut(body, c.kind === 'feed' ? 700 : 3000) || undefined,
    discussion: conversation(comments),
    discussionUrl: c.discussion,
    signals: signals(c)
  };
}

// =====================================================================
// main
// =====================================================================
async function main() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(NOW);
  const dateLabel = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'short' }).format(NOW);
  console.log(`Building Sift for ${today}`);

  // Backup schedules run later in the morning; they stop here if today's edition already exists.
  const already = await lastEdition();
  if (already.date === today && !process.env.FORCE && !MOCK) {
    console.log("Today's edition already exists. Nothing to do.");
    return;
  }

  let all;
  if (MOCK) {
    all = JSON.parse(await readFile(MOCK, 'utf8'));
    console.log(`Using mock data: ${all.length}`);
  } else {
    console.log('Gathering:');
    all = (await Promise.all([
      safe('Hacker News', hackerNews),
      safe('Reddit', reddit),
      safe('GitHub', github),
      safe('Bluesky', bluesky),
      safe('Mastodon', mastodon),
      safe('Lobsters', lobsters),
      safe('Dev.to', devto),
      safe('Blogs and feeds', feeds)
    ])).flat();
  }

  const recent = await recentUrls();
  const seen = new Set();
  const pool = all.filter((c) => {
    const k = normUrl(c.url);
    if (!c.title || BLOCK.test(blob(c)) || seen.has(k) || recent.has(k)) return false;
    seen.add(k);
    return true;
  });
  percentiles(pool);
  console.log(`Candidates after filtering: ${pool.length}`);
  if (pool.length < 12) throw new Error('Too few candidates today; keeping the previous edition.');

  const bySource = {};
  pool.forEach((c) => (bySource[c.source] = (bySource[c.source] || 0) + 1));
  console.log('By source:', JSON.stringify(bySource));
  console.log('By topic:', JSON.stringify(Object.fromEntries(TOPICS.map((t) => [t.id, pool.filter((c) => t.re.test(blob(c))).length]))));
  if (process.env.DRY_RUN) {
    await writeFile(path.join(ROOT, 'candidates.json'), JSON.stringify(pool, null, 2));
    console.log('DRY_RUN: wrote candidates.json');
    return;
  }

  const used = new Set();
  const take = (c) => { if (c) used.add(c); return c; };
  // Dev.to and Mastodon only feed the topic cards below; the main edition stays as it was.
  const topicOnly = pool.filter((c) => c.kind === 'devto' || c.kind === 'masto');
  topicOnly.forEach((c) => used.add(c));

  // How many of each card Sift may show, and how good a story must be to earn the extra slots.
  // The first card of a kind only needs to exist; extra ones need a score of at least `bar`.
  const SLOTS = {
    claude: { max: 3, bar: 0.8 },
    build: { max: 3, bar: 1.0 },
    debate: { max: 2 },
    steal: { max: 2, bar: 1.2 },
    news: { max: 2, bar: 1.3 },
    wildcard: { max: 1 }
  };
  const MAX_CARDS = 12;

  function fill(kind, test, scoreFn = base, perSource = 2, topicFirst = true) {
    const out = [];
    for (let i = 0; i < SLOTS[kind].max; i++) {
      const c = topicFirst ? pickTopic(pool, used, test, scoreFn, perSource, out) : pickBest(pool, used, test, scoreFn, perSource, out);
      if (!c || (i > 0 && scoreFn(c) < SLOTS[kind].bar)) break;
      out.push(take(c));
    }
    return out;
  }

  // Shipped with Claude: real things people made using Claude
  // Only design-related Claude builds: they must match your topic or design words too.
  const claudeBuilt = fill('claude', (c) => isClaudeBuild(c) && (TOPIC.test(blob(c)) || BOOST_DESIGN.test(blob(c))), (c) => base(c) + (isBuild(c) || /built with claude|showcase/i.test(c.flair || '') ? 0.3 : 0), 2, false);

  // Builds on your topic
  const builds = fill('build', isBuild);

  // The lead: the richest of all the builds
  const richness = (c) => base(c) + (c.kind === 'github' ? -0.3 : 0) + ((c.text || '').length > 60 ? 0.15 : 0) + (c.comments > 20 ? 0.15 : 0);
  const allBuilds = [...claudeBuilt.map((c) => ['claude', c]), ...builds.map((c) => ['build', c])];
  const lead = allBuilds.sort((a, b) => richness(b[1]) - richness(a[1]))[0];

  // Debates: lots of comments relative to points, so people disagree
  const debatable = pool
    .filter((c) => !used.has(c) && (c.kind === 'hn' || c.kind === 'reddit' || c.kind === 'lobsters') && c.comments >= 40)
    .map((c) => ({ c, v: c.comments * Math.min(2, c.comments / Math.max(1, c.score)) * (TOPIC.test(blob(c)) ? 3 : 1) }))
    .sort((a, b) => b.v - a.v).map((x) => x.c)
    .slice(0, 6);
  const debates = [];
  for (const c of debatable) {
    if (debates.length >= SLOTS.debate.max) break;
    if (debates.length > 0 && !(TOPIC.test(blob(c)) && c.comments >= 100)) continue;
    const d = await debateCard(c);
    if (d) { used.add(c); d.source = c.source; debates.push(d); }
  }

  const steals = fill('steal', (c) => c.role === 'steal' || STEAL_WORDS.test(c.title),
    (c) => base(c) + (STEAL_WORDS.test(c.title) ? 0.4 : 0) + (c.role === 'steal' ? 0.2 : 0), 1);
  const news = fill('news', (c) => !isBuild(c) && (c.role === 'news' || (NEWS_WORDS.test(c.title) && NEWS_TOPICS.test(c.title))), base, 1);
  const wild = fill('wildcard', (c) => c.role === 'wildcard' || (WILD_WORDS.test(c.title) && !NOT_WILD.test(c.title)), (c) => base(c) + (c.role === 'wildcard' ? 0.3 : 0), 1, false);

  const stories = [];
  const addBuild = async (type, c, isLead) => {
    const s = await buildCard(c, isLead);
    s.type = type; s.source = c.source; s.url = c.url;
    stories.push(s);
  };
  if (lead) await addBuild(lead[0], lead[1], true);
  for (const [type, c] of allBuilds) if (!lead || c !== lead[1]) await addBuild(type, c, false);
  stories.push(...debates);
  for (const [type, list] of [['steal', steals], ['news', news], ['wildcard', wild]]) {
    for (const c of list) {
      const s = await simpleCard(type, c);
      s.source = c.source; s.url = c.url;
      stories.push(s);
    }
  }
  // Keep the wildcard last even when trimming to MAX_CARDS
  if (stories.length > MAX_CARDS) {
    const w = stories.filter((x) => x.type === 'wildcard');
    const rest = stories.filter((x) => x.type !== 'wildcard').slice(0, MAX_CARDS - w.length);
    stories.length = 0; stories.push(...rest, ...w);
  }

  // A few more cards for each topic people can pick (the edition above is the AI design one).
  topicOnly.forEach((c) => used.delete(c));
  const more = [];
  const topicScore = (c) => (c.pct || 0) + ((c.text || '').length > 80 ? 0.1 : 0) + (BOOST_DESIGN.test(blob(c)) ? 0.1 : 0);
  async function topicCard(c) {
    if (isClaudeBuild(c) || isBuild(c)) {
      const s = await buildCard(c, false);
      s.type = isClaudeBuild(c) ? 'claude' : 'build'; s.source = c.source; s.url = c.url;
      return s;
    }
    if ((c.kind === 'hn' || c.kind === 'lobsters') && c.comments >= 60 && c.comments / Math.max(1, c.score) > 0.8) {
      const d = await debateCard(c);
      if (d) { d.source = c.source; return d; }
    }
    const s = await simpleCard(c.role === 'steal' || STEAL_WORDS.test(c.title) ? 'steal' : 'news', c);
    s.source = c.source; s.url = c.url;
    return s;
  }
  for (const t of TOPICS) {
    if (t.id === 'ai-design') continue;
    const counts = {};
    const picks = pool
      .filter((c) => !used.has(c) && c.role !== 'wildcard' && t.re.test(blob(c)))
      .sort((a, b) => topicScore(b) - topicScore(a))
      .filter((c) => (counts[c.source] = (counts[c.source] || 0) + 1) <= 2)
      .slice(0, MORE_PER_TOPIC);
    for (const c of picks) {
      used.add(c);
      try {
        const s = await topicCard(c);
        s.for = t.id;
        more.push(s);
      } catch (e) {
        console.log(`    ${t.id}: ${c.title} skipped (${e.message})`);
      }
    }
  }

  // Which topics each card fits, so Sift can mix an edition for each person.
  const fits = (s) => TOPICS.filter((t) => t.re.test(`${s.title} ${s.body || ''}`)).map((t) => t.id);
  for (const s of stories) s.topics = [...new Set(['ai-design', ...fits(s)])];
  for (const s of more) s.topics = [...new Set([s.for, ...fits(s)])];

  // Short list titles, reading time, tidy empties
  for (const s of [...stories, ...more]) {
    s.short = shortTitle(s.title);
    s.minutes = minutesFor(s);
    Object.keys(s).forEach((k) => (s[k] === undefined || s[k] === '' || (Array.isArray(s[k]) && !s[k].length)) && delete s[k]);
  }
  if (stories.length < 4) throw new Error(`Only ${stories.length} stories today; keeping the previous edition.`);

  const last = await lastEdition();
  const edition = {
    edition: last.date === today ? last.n : last.n + 1,
    date: today,
    dateLabel,
    minutes: Math.max(4, stories.reduce((t, s) => t + s.minutes, 0)),
    generatedAt: new Date(NOW).toISOString(),
    topicList: TOPICS.map((t) => ({ id: t.id, label: t.label })),
    stories,
    more
  };

  await mkdir(EDITIONS, { recursive: true });
  const out = JSON.stringify(edition, null, 2) + '\n';
  await writeFile(path.join(EDITIONS, `${today}.json`), out);
  await writeFile(path.join(EDITIONS, 'latest.json'), out);
  console.log(`Wrote edition ${edition.edition}:`);
  stories.forEach((s) => console.log(`  ${s.type.padEnd(8)} ${s.title} (${s.source})`));
  console.log(`More for topics: ${more.length}`);
  more.forEach((s) => console.log(`  ${s.for.padEnd(15)} ${s.type.padEnd(8)} ${s.title} (${s.source})`));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
