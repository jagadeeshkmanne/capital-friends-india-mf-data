/**
 * For the fund houses whose sites only answer a real browser: opens the site in Chrome on this machine, the way you
 * would yourself, and saves the month's files into raw/<month>/<fund house>/.
 *
 * Each fund house here has a short recipe that gets its page to show the month's list (pick the month, click the tab,
 * page through the list). Which links on that page are the month's files is still decided by the fund house's rule in
 * fund-houses.json, exactly as for every other fund house. Three sites have no links at all, only a download button;
 * their recipes click it.
 *
 * Needs "npm install" (playwright-core) and Google Chrome. It uses a fresh, empty Chrome profile: nothing of yours
 * (logins, history) is touched. If a site refuses this too, download its file by hand into the folder the run names.
 */
const fs = require('fs'), path = require('path');
const F = require('./core');
const { keep, writeManifest } = require('./fetch');

const MONTH = function (m) { return F.FH_MONTHS[m.m - 1]; };
const FY = function (m, sep) { return m.m >= 4 ? m.y + sep + (m.y + 1) : (m.y - 1) + sep + m.y; };   // April to March

async function settle(page, ms) {
  try { await page.waitForLoadState('networkidle', { timeout: ms || 15000 }); } catch (e) { /* a page that never goes quiet */ }
  await page.waitForTimeout(1000);
}
async function open(page, url) { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }); await settle(page); }

/** Sets an ordinary <select> the way a person would: finds the one "which" describes and picks the option whose text or value is "want". */
async function pick(page, which, want) {
  const done = await page.evaluate(function (a) {
    const fits = function (s) {
      const tag = [s.id, s.name, s.getAttribute('ng-model'), s.getAttribute('aria-label'), s.className].join(' ').toLowerCase();
      return typeof a.which === 'number' ? false : tag.indexOf(a.which.toLowerCase()) >= 0;
    };
    const all = Array.prototype.slice.call(document.querySelectorAll('select'));
    const list = typeof a.which === 'number' ? [all[a.which]].filter(Boolean) : all.filter(fits);
    for (let i = 0; i < list.length; i++) {
      const s = list[i], opts = Array.prototype.slice.call(s.options);
      const o = opts.filter(function (x) { return a.want.some(function (w) { return x.text.trim().toLowerCase() === w.toLowerCase() || x.value === w || x.value.replace(/^\w+:/, '') === w; }); })[0];
      if (!o) continue;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value);
      s.dispatchEvent(new Event('input', { bubbles: true }));
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    return false;
  }, { which: which, want: [].concat(want).map(String) });
  if (!done) throw new Error('No dropdown "' + which + '" with the choice "' + [].concat(want)[0] + '" on the page');
  await settle(page, 8000);
}

/** The same for an "Ant Design" dropdown (Jio BlackRock): the nth one on the page. */
async function antPick(page, nth, want) {
  const done = await page.evaluate(async function (a) {
    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    const sel = document.querySelectorAll('.ant-select')[a.nth];
    if (!sel) return 'no dropdown';
    if (sel.textContent.trim() === a.want) return 'ok';
    // Ant Design 6 (Jio, December 2026) has .ant-select-content where 5 had .ant-select-selector
    (sel.querySelector('.ant-select-selector') || sel.querySelector('.ant-select-content') || sel).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await wait(600);
    const dd = document.querySelector('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
    if (!dd) return 'did not open';
    const holder = dd.querySelector('.rc-virtual-list-holder');
    for (let i = 0; i < 12; i++) {
      const o = Array.prototype.slice.call(dd.querySelectorAll('.ant-select-item-option')).filter(function (x) { return (x.getAttribute('title') || x.textContent.trim()) === a.want; })[0];
      if (o) { o.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); o.click(); return 'ok'; }
      if (!holder) break;
      holder.scrollTop += 120;
      await wait(250);
    }
    return 'no choice "' + a.want + '"';
  }, { nth: nth, want: want });
  if (done !== 'ok') throw new Error('Dropdown ' + (nth + 1) + ': ' + done);
  await settle(page, 8000);
}

/** Clicks something by its text, if it is there and not already open. */
async function clickText(page, text, opt) {
  const loc = page.getByText(text, { exact: !(opt && opt.loose) }).first();
  if (!(await loc.count())) { if (opt && opt.optional) return false; throw new Error('"' + String(text) + '" is not on the page'); }
  await loc.scrollIntoViewIfNeeded().catch(function () {});
  await loc.click({ timeout: 15000 });
  await settle(page, 8000);
  return true;
}

/** A list shown a few lines at a time: the page's HTML with every page of the list, by pressing "Next" (or the next number). */
async function allPages(page, max) {
  let html = '', n = 1;
  for (; n <= (max || 40); n++) {
    html += '\n' + await page.content();
    const went = await page.evaluate(function (num) {
      const box = Array.prototype.slice.call(document.querySelectorAll('[class*="pagination"], [class*="pager"], nav'));
      const inside = function (sel) { let out = []; box.forEach(function (b) { out = out.concat(Array.prototype.slice.call(b.querySelectorAll(sel))); }); return out; };
      const off = function (e) { return e.disabled || /disabled/i.test(e.className + ' ' + (e.parentElement ? e.parentElement.className : '')) || e.getAttribute('aria-disabled') === 'true'; };
      let next = null;
      ['a, button', 'li, span'].forEach(function (kind) {   // the link or button itself first; the box around it only when there is none
        const els = inside(kind);
        if (!next) next = els.filter(function (e) { return /^(next|\u203a|\u00bb|>)$/i.test(e.textContent.trim()) && !off(e) && e.offsetParent; })[0];
        if (!next) next = els.filter(function (e) { return e.textContent.trim() === String(num + 1) && !off(e) && e.offsetParent; })[0];
      });
      if (!next) return false;
      next.click();
      return true;
    }, n);
    if (!went) break;
    await settle(page, 8000);
  }
  return html;
}

/** Clicks a download button and returns the file that arrives: { buf, name, url }. */
async function clickDownload(page, loc) {
  await loc.scrollIntoViewIfNeeded().catch(function () {});
  const arrives = page.waitForEvent('download', { timeout: 90000 });
  arrives.catch(function () {});   // if nothing arrives, the await below says so
  try { await loc.click({ timeout: 10000 }); }
  catch (e) { await loc.evaluate(function (el) { el.click(); }); }   // an icon the browser takes for hidden is clicked directly
  const d = await arrives, file = await d.path();
  return { buf: fs.readFileSync(file), name: d.suggestedFilename(), url: d.url() };
}

/** One file by its address, through the browser's own session. */
async function download(page, url) {
  try {
    const res = await page.context().request.get(F.fhSafeUrl_(url), { timeout: 120000, headers: { Referer: page.url() } });
    if (res.ok()) { const buf = await res.body(); if (F.fhSniff_(buf)) return buf; }
  } catch (e) { /* the click below is the second try */ }
  const got = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    page.evaluate(function (u) { const a = document.createElement('a'); a.href = u; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }, F.fhSafeUrl_(url))
  ]);
  return fs.readFileSync(await got[0].path());
}

/** The first plain address in a fund house's "page" (it can also hold notes such as NEAR or BASE:...). */
function pageUrl(h) { return String(h.page).split(/\s+/).filter(function (t) { return /^https?:\/\//i.test(t); })[0] || ''; }
/** The page the fund house's rule reads, and the page a person would open (they are usually the same). */
function listPage(c) { return pageUrl(c.h) || c.h.site; }
function sitePage(c) { return c.h.site || pageUrl(c.h); }

/**
 * The recipes. Each gets the page to show the month and returns { html, url } (what the page shows, and its address),
 * or saves files itself with c.save({ buf, name, url, title }) for a site that has only a download button.
 */
const RECIPES = {
  // The fund house's rule as it stands, with the browser doing the asking: every address in its "page" is opened (or
  // posted to, from the fund house's own site) and what comes back is handed to the rule. This is what Tata, HDFC, Old
  // Bridge and Abakkus need, and what any other fund house falls back to when plain requests are refused.
  page: async function (page, c) {
    const pages = [], tokens = String(c.h.page).split(/\s+/).filter(function (x) { return /^(POST:)?https?:\/\//i.test(x); });
    let home = false;
    for (let i = 0; i < tokens.length; i++) {
      const key = F.fhFill_(tokens[i], c.m, ''), post = key.match(/^POST:(?:(.*?)\?(.*)|(.*))$/);
      if (!post) { await open(page, F.fhSafeUrl_(key)); pages.push({ url: key, html: await page.content() }); continue; }
      const url = post[1] || post[3], json = /^\{/.test(post[2] || ''), body = json ? decodeURIComponent(post[2]) : post[2] || '';
      const type = json ? 'application/json; charset=utf-8' : 'application/x-www-form-urlencoded; charset=UTF-8';
      if (!home) { await open(page, c.h.site || new URL(url).origin); home = true; }   // asked from the fund house's own page, as its site does
      let text = '';
      try { text = await page.evaluate(async function (a) { const r = await fetch(a.url, { method: 'POST', headers: { 'Content-Type': a.type, 'X-Requested-With': 'XMLHttpRequest' }, body: a.body }); return r.ok ? await r.text() : ''; }, { url: url, type: type, body: body }); } catch (e) { text = ''; }
      if (!text) { const res = await page.context().request.post(url, { data: body, headers: { 'Content-Type': type, 'X-Requested-With': 'XMLHttpRequest', Referer: page.url() } }); text = res.ok() ? await res.text() : ''; }
      pages.push({ url: key, html: text });
    }
    return { pages: pages };
  },

  // Pick the financial year and the month in the first pair of dropdowns (the others are fortnightly and half-yearly).
  navi: async function (page, c) {
    const url = listPage(c);
    await open(page, url);
    await pick(page, 'financial_year', FY(c.m, '-'));
    await pick(page, 'duration', MONTH(c.m));
    return { html: await page.content(), url: url };
  },

  // Two dropdowns: the financial year (already this year's) and the month.
  jio: async function (page, c) {
    const url = listPage(c);
    await open(page, url);
    await antPick(page, 0, FY(c.m, '-'));
    await antPick(page, 1, MONTH(c.m));
    return { html: await page.content(), url: url };
  },

  // A row "Monthly Portfolio - October 2026" with a download icon and no link.
  iti: async function (page, c) {
    await open(page, listPage(c));
    const row = page.locator('div.file-list-section').filter({ hasText: new RegExp('Monthly\\s+Portfolio\\s*-\\s*' + MONTH(c.m) + '\\s+' + c.m.y, 'i') }).first();
    if (!(await row.count())) return {};
    const d = await clickDownload(page, row.locator('a:has(img[src*="download"])').first());
    await c.save(Object.assign(d, { title: 'Monthly Portfolio - ' + MONTH(c.m) + ' ' + c.m.y }));
    return {};
  },

  // A notice to accept, a section to open, a tab to choose, then a button "Download Monthly Portfolio Disclosure - October, 2026".
  mahindra: async function (page, c) {
    await open(page, sitePage(c));
    const notice = page.locator('.mf-cta-accept-not-us-person-download-disclaimer').first();   // "I am not a US person / resident of Canada"
    if (await notice.count() && await notice.isVisible()) { await notice.click(); await settle(page, 5000); }
    const want = function () { return page.locator('button[aria-label*="Download"][aria-label*="Monthly Portfolio"][aria-label*="' + MONTH(c.m) + '"][aria-label*="' + c.m.y + '"]').first(); };
    if (!(await want().count())) {
      const toggle = page.getByRole('button', { name: 'Toggle Portfolio Disclosure', exact: true }).first();
      if (await toggle.count() && (await toggle.getAttribute('aria-expanded')) !== 'true') { await toggle.click(); await settle(page, 5000); }
      const tab = page.getByRole('tab', { name: 'Monthly Portfolio Disclosure', exact: true }).first();
      if (await tab.count()) { await tab.click(); await settle(page, 5000); }
    }
    if (!(await want().count())) return {};
    const d = await clickDownload(page, want());
    await c.save(Object.assign(d, { title: 'Monthly Portfolio Disclosure - ' + MONTH(c.m) + ' ' + c.m.y }));
    return {};
  },

  // Two sections to open (a second click would close them), a year and a month to choose, then a card with a Download button.
  axis: async function (page, c) {
    await open(page, listPage(c));
    const openHeader = async function (re) {
      const hd = page.locator('.mf-component-accordion-header[role=button]').filter({ hasText: re }).first();
      if (!(await hd.count())) throw new Error('The section ' + re + ' is not on the page');
      if ((await hd.getAttribute('aria-expanded')) !== 'true') { await hd.scrollIntoViewIfNeeded().catch(function () {}); await hd.click(); await settle(page, 6000); }
    };
    await openHeader(/\d+\.\s*Portfolios\s*$/i);
    await openHeader(/Monthly Scheme Portfolios/i);
    const choose = async function (label, want) {
      const dd = page.locator('.mf-default-dropdown').filter({ hasText: label }).filter({ has: page.locator('input') });
      const n = await dd.count();
      for (let i = 0; i < n; i++) {
        const one = dd.nth(i);
        if (!(await one.isVisible())) continue;
        await one.locator('input').first().click();
        const o = page.locator('div.option[role=option]').filter({ hasText: new RegExp('^\\s*' + want + '\\s*$', 'i') }).first();
        if (await o.count()) { await o.click(); await settle(page, 6000); return; }
      }
      throw new Error('No "' + label + '" dropdown with the choice ' + want);
    };
    await choose('Select a Year', String(c.m.y));
    await choose('Select a Month', MONTH(c.m));
    const dd = ('0' + new Date(c.m.y, c.m.m, 0).getDate()).slice(-2), mm = ('0' + c.m.m).slice(-2);
    const card = page.locator('div.pdf-card').filter({ hasText: new RegExp('Monthly Portfolio\\s*' + dd + '-' + mm + '-' + c.m.y) }).first();
    if (!(await card.count())) return {};
    const d = await clickDownload(page, card.locator('button.download-btn').first());
    await c.save(Object.assign(d, { title: 'Monthly Portfolio ' + dd + '-' + mm + '-' + c.m.y }));
    return {};
  },

  // The monthly files are under one tab of the page.
  edelweiss: async function (page, c) {
    const url = sitePage(c);
    await open(page, url);
    await clickText(page, 'Monthly Portfolio and Risk-o-Meter', { loose: true });
    return { html: await page.content(), url: url };
  },

  // Choose "Monthly Portfolio of Schemes" and the financial year, then go through the list five files at a time.
  jm: async function (page, c) {
    const url = listPage(c);
    await open(page, url);
    await pick(page, 1, 'Monthly Portfolio of Schemes');
    await pick(page, 2, [FY(c.m, ' - '), FY(c.m, '-')]);
    return { html: await allPages(page, 40), url: url };
  },

  // Choose "Monthly" and press View; every month's files are then on the page, named by their link text.
  sundaram: async function (page, c) {
    const url = sitePage(c);
    await open(page, url);
    await pick(page, 'Cbx_Category', 'Monthly');
    // the button whose text is just "View": the site's menus also have "View/Modify KYC" links, hidden until opened
    await page.locator('input[value="View"], button:text-is("View"), a:text-is("View")').first().click({ timeout: 15000 });
    await settle(page, 15000);
    return { html: await page.content(), url: url };
  },

  // Choose the year and the month, then go through the list ten files at a time.
  union: async function (page, c) {
    const url = listPage(c);
    await open(page, url);
    await pick(page, 'year', String(c.m.y));
    await pick(page, 'month', [String(c.m.m), ('0' + c.m.m).slice(-2), MONTH(c.m)]);
    return { html: await allPages(page, 20), url: url };
  },

  // The site's own list of files, asked for from inside its page (the same request the page makes).
  pgim: async function (page, c) {
    await open(page, sitePage(c));
    const api = new URL('/api/v1/brochure/published/disclosure', sitePage(c)).href;
    const text = await page.evaluate(async function (u) {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ headerId: 2, sectionId: 'SECTION_747960037', source: 'W', branchCode: null }) });
      return r.ok ? await r.text() : '';
    }, api);
    return { html: text, url: api };
  },
  whiteoak: async function (page, c) {
    await open(page, sitePage(c));
    const api = pageUrl(c.h);   // the site's own list of files (its "page" in fund-houses.json)
    let text = '';
    try { text = await page.evaluate(async function (u) { const r = await fetch(u); return r.ok ? await r.text() : ''; }, api); } catch (e) { text = ''; }
    if (!text) { const res = await page.context().request.get(api, { headers: { Referer: page.url() } }); text = res.ok() ? await res.text() : ''; }
    return { html: text, url: api };
  }
};

/** The month's links in what the browser was shown, by the fund house's own rule (the same matching as without a browser).
 *  pages: [{ url, html }]. The reader keeps the pages it has read by their address, so they are put there for it. */
function linksIn(h, m, pages, own) {
  const R = { log: [], problems: [] };
  const notes = String(h.page).split(/\s+/).filter(function (t) { return /^(BASE:|HOST:|NEAR(:\d+)?$|EOM:?$)/i.test(t); });
  // a recipe that showed a page of its own choosing: the rule is asked about that page; else about the rule's own pages
  const spec = own ? pages.map(function (p) { return p.url; }).concat(notes).join(' ') : h.page;
  pages.forEach(function (p) { if (p.html) F.FH_PAGES[p.url] = { code: 200, text: p.html }; });
  try { return /^auto$/i.test(h.format) ? F.fhAutoLinks_(spec.split(/\s+/).filter(function (t) { return !/^(BASE:|HOST:|NEAR(:\d+)?$|EOM:?$)/i.test(t); }).join(' '), m, R, h.name, []) : F.fhPageLinks_(spec, h.format, m, R, h.name, null); }
  finally { pages.forEach(function (p) { delete F.FH_PAGES[p.url]; }); }
}

async function start(opt) {
  let pw;
  try { pw = require('playwright-core'); } catch (e) { return { error: 'the browser step needs "npm install" first' }; }
  try {
    const channel = process.env.MFDATA_BROWSER || 'chrome';   // "msedge" works too; "bundled" uses a browser Playwright installed itself
    const browser = await pw.chromium.launch(Object.assign({ headless: !!(opt && opt.headless) }, channel === 'bundled' ? {} : { channel: channel }));
    // without a window Chrome calls itself "HeadlessChrome", and some sites show such a browser nothing: it gives its usual name
    let ua = '';
    if (opt && opt.headless) { try { const p = await browser.newPage(); ua = (await p.evaluate(function () { return navigator.userAgent; })).replace(/HeadlessChrome/g, 'Chrome'); await p.close(); } catch (e) { ua = ''; } }
    const context = await browser.newContext(Object.assign({ acceptDownloads: true, viewport: { width: 1366, height: 900 } }, ua ? { userAgent: ua } : {}));
    return { browser: browser, context: context, close: function () { return browser.close().catch(function () {}); } };
  } catch (e) { return { error: 'Chrome could not be started (' + String(e.message || e).split('\n')[0].slice(0, 120) + ')' }; }
}

/** One fund house, one month, in the browser. Updates the folder's files.json and returns { status, detail, got }. */
async function fetchHouse(session, h, m, dir, man) {
  const recipe = RECIPES[h.browser || 'page'];
  if (!recipe) return { status: 'ERROR', detail: 'fund-houses.json names a browser recipe "' + h.browser + '" that src/browser.js does not have', got: 0 };
  const key = F.fhKey_(m), page = await session.context.newPage();
  let got = 0, timer = null;
  const have = {};
  man.files.forEach(function (f) { if (f.url) have[F.fhSrcKey_(f.url)] = 1; });
  const c = { h: h, m: m, save: async function (d) {
    const kind = F.fhSniff_(d.buf);
    if (!kind) throw new Error('What the site sent is not a workbook (' + (d.name || d.url || '') + ')');
    const real = /^https?:\/\//i.test(d.url || '') && /\.(xlsx|xls|zip)([?#]|$)/i.test(d.url);   // a button's file often has no address of its own
    keep(dir, man, { url: real ? d.url : '', name: d.name || h.id + '-' + key + '.xlsx', page: h.site || pageUrl(h), kind: kind, buf: d.buf, k: { title: d.title || '' }, via: 'browser' });
    got++;
  } };
  try {
    const out = await Promise.race([recipe(page, c), new Promise(function (resolve, reject) { timer = setTimeout(function () { reject(new Error('gave up after 5 minutes')); }, 300000); })]);
    if (out && (out.html || out.pages)) {
      const links = out.pages ? linksIn(h, m, out.pages, false) : linksIn(h, m, [{ url: out.url, html: out.html }], true);
      for (let i = 0; i < links.length; i++) {
        if (have[F.fhSrcKey_(links[i].url)]) continue;
        const buf = await download(page, links[i].url), kind = F.fhSniff_(buf);
        if (!kind) continue;
        keep(dir, man, { url: links[i].url, kind: kind, buf: buf, k: { code: links[i].code || '', title: links[i].title || '', asOn: !F.fhMonthHit_(F.fhDecode_(links[i].url), m) }, via: 'browser' });
        have[F.fhSrcKey_(links[i].url)] = 1;
        got++;
      }
    }
    if (!got && !man.files.length) {
      fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: path.join(dir, '_browser-nothing.png') }).catch(function () {});
      return { status: 'NOT_PUBLISHED', detail: 'the site shows no ' + F.fhLabel_(m) + ' file (a picture of the page is in the folder)', got: 0 };
    }
    man.status = 'OK'; man.detail = man.files.length + ' file(s), in the browser'; man.checked = new Date().toISOString();
    writeManifest(dir, man);
    return { status: 'OK', detail: man.detail, got: got };
  } catch (e) {
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, '_browser-failed.png') }).catch(function () {});
    if (got) { man.status = 'PARTIAL'; man.detail = man.files.length + ' file(s), then: ' + String(e.message || e).split('\n')[0].slice(0, 160); man.checked = new Date().toISOString(); writeManifest(dir, man); }
    return { status: got ? 'PARTIAL' : 'ERROR', detail: String(e.message || e).split('\n')[0].slice(0, 200) + ' (a picture of the page is in the folder)', got: got };
  } finally {
    clearTimeout(timer);
    await page.close().catch(function () {});
  }
}

module.exports = { start: start, fetchHouse: fetchHouse, linksIn: linksIn, RECIPES: RECIPES, pageUrl: pageUrl };
