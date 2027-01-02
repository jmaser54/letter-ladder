// A signed-in player whose players/{uid} record has gone missing. It held their
// leaderboard setting, so the setting is worked out from their own results: any
// hidden one means they had turned it off. Real pages, fake Firebase. In the
// browser each test starts as a device that has never seen the setting.
const { newPage, run, assertEqual } = require('./helpers/harness');

const DAY = '2026-10-30', NEXT = '2026-10-31';
const UID = 'acct1', NAME = 'Jeff_Test', EMAIL = 'jeff_test@players.letterladder.io', PW = 'made-up-pass-1';
const RECORD = `players/${UID}`, NEW = `leaderboardEntries/${UID}_${DAY}_easy`, SEEN = `letterladder:leaderboardVisible:${UID}`, WAITING = `letterladder:leaderboardWaiting:${UID}`;
const ME = { uid: UID, isAnonymous: false, email: EMAIL };
const at = (day, h = 12) => new Date(`${day}T${h}:00:05-04:00`);
const result = (date, visible, o = {}) => ({ [`leaderboardEntries/${o.uid || UID}_${date}_easy`]: { date, tier: 'easy', timeMs: 30000, hintsUsed: 0, uid: UID, displayName: NAME, isGuest: false, visible, createdAt: 1, ...o } });
const PRIVATE = { ...result('2026-10-27', false), ...result('2026-10-28', false) };
const PUBLIC = { ...result('2026-10-27', true), ...result('2026-10-28', true) };
const LS = { 'letterladder:timerChoice': 'timed', 'letterladder:timerChoiceMade': '1', 'letterladder:lastViewedDateKey': DAY, 'letterladder:activeTier': 'easy', 'letterladder:keyboardEnabled': 'true', 'letterladder:howToPlaySeen': '1' };
const NAMED = { ...LS, 'letterladder:accountUsername': NAME };

async function open(browser, { docs = {}, user = ME, ls = NAMED, now = at(DAY), ...fake } = {}){
  const { ctx, page } = await newPage(browser, { fake: { user, docs, accounts: [{ uid: UID, email: EMAIL, password: PW }], ...fake }, localStorage: ls, now });
  // Every value an entry's "visible" has been given on any page, in order.
  await ctx.addInitScript(() => { window.__FAKE_FB_WRITES = []; const push = window.__FAKE_FB_WRITES.push;
    window.__FAKE_FB_WRITES.push = function(w){ if(/^(leaderboardEntries|players)\//.test(w.path)){ const l = JSON.parse(sessionStorage.getItem('__log') || '[]'); l.push([w.path, w.data && (w.path[0] === 'p' ? w.data.leaderboardVisible : w.data.visible)]); sessionStorage.setItem('__log', JSON.stringify(l)); } return push.call(this, w); }; });
  return { ctx, page };
}
const ready = async page => { await page.waitForFunction(() => window.LetterLadderAuth && typeof accountScopeReady !== 'undefined' && accountScopeReady === true, null, { timeout: 20000 }); await page.waitForTimeout(700); };
const game = async (page, base) => { await page.goto(base + '/game.html'); await ready(page); };
const profile = async (page, base) => {
  await page.goto(base + '/profile.html');
  await page.waitForFunction(() => { const t = document.getElementById('leaderboard-vis-toggle'); return t && (t.hasAttribute('aria-pressed') || document.getElementById('leaderboard-vis-error')); }, null, { timeout: 20000 });
  return page.$eval('#leaderboard-vis-toggle', t => [t.getAttribute('aria-pressed'), t.disabled]);
};
async function login(page, base, pg, name = NAME){
  await page.goto(`${base}/${pg}.html`); await page.waitForTimeout(900);
  const f = pg === 'game' ? ['#acct-username-field', '#acct-password-field', '#acct-submit-btn'] : ['#auth-username', '#auth-password', '#auth-submit'];
  await page.keyboard.press('Escape'); await page.click('#account-icon-btn'); await page.click('.account-dropdown a:has-text("Log in")');
  await page.fill(f[0], name); await page.fill(f[1], PW); await page.click(f[2]);
}
const loggedIn = async page => { await page.waitForFunction(() => localStorage.getItem('letterladder:accountUsername'), null, { timeout: 20000 }); await page.waitForTimeout(1300); };
async function solve(page, settle = 1200){
  for(const w of ['neat', 'tan']){ const len = await page.evaluate(() => activeLength); await page.click(`#rung-input-${len}`); await page.keyboard.type(w, { delay: 20 }); await page.waitForTimeout(400); }
  await page.waitForTimeout(settle);
}
const docsOf = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__fake_fb')).docs || {});
const shown = async page => Object.entries(await docsOf(page)).filter(([k, v]) => k.startsWith(`leaderboardEntries/${UID}_`) && v.visible).map(([k]) => k.slice(`leaderboardEntries/${UID}_`.length)).sort();
const everShown = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('__log') || '[]').filter(([, v]) => v === true).map(([p]) => p));
const setting = async page => { const r = (await docsOf(page))[RECORD]; return r ? r.leaderboardVisible : 'no record'; };
const setFake = (page, o) => page.evaluate(o => { const c = JSON.parse(sessionStorage.getItem('__fake_fb')); for(const [k, v] of Object.entries(o)){ if(v === null){ delete c[k]; delete window.__FAKE_FB[k]; } else { c[k] = v; window.__FAKE_FB[k] = v; } } sessionStorage.setItem('__fake_fb', JSON.stringify(c)); }, o);
const local = (page, k) => page.evaluate(k => localStorage.getItem(k), k);
const boards = async (page, base) => { // what anyone sees: today's board and a past day's
  await page.goto(base + '/leaderboard.html'); await page.waitForTimeout(1000); const a = await page.evaluate(n => document.body.innerText.includes(n), NAME);
  await page.goto(base + '/past-leaderboards.html'); await page.waitForTimeout(1500); return [a, await page.evaluate(n => document.body.innerText.includes(n), NAME)];
};
// The same device on the next day.
async function nextDay(browser, base, page, ctx){
  const docs = await docsOf(page), ls = await page.evaluate(() => ({ ...localStorage })); await ctx.close();
  const r = await open(browser, { docs, ls, now: at(NEXT) });
  await r.page.goto(base + '/index.html'); await r.page.waitForTimeout(500); await r.page.goto(base + '/game.html?play=today'); await ready(r.page); // a new day starts on the home page
  assertEqual(await local(r.page, `letterladder:leaderboardRepairChecked:${UID}`), NEXT, 'the daily check ran'); return r;
}

const ROUTES = {
  'log in on the game page': async (page, base) => { await login(page, base, 'game'); await loggedIn(page); await ready(page); },
  'log in on the home page, then play': async (page, base) => { await login(page, base, 'index'); await loggedIn(page); await game(page, base); },
  'already signed in, open the game': game,
  'already signed in, open the profile first': async (page, base) => { assertEqual(await profile(page, base), ['false', false], 'the profile shows off'); await game(page, base); },
};
const FAULTS = ['fail', 'denied', 'hang', 'cache'];

const [part, parts] = (process.env.SHARD || '1/1').split('/').map(Number);
module.exports = run('Missing player record', [
  ...Object.entries(ROUTES).map(([how, go]) => [`hidden results, new device, ${how}: rebuilt as off; old and new results stay hidden, next day too`, async ({ browser, base }) => {
    // Without a record, each page only knows the sign-in address it gives new accounts itself.
    const out = /^log in/.test(how), email = /home page/.test(how) ? 'jeff_test@letterladder.user' : EMAIL;
    let { ctx, page } = await open(browser, { docs: PRIVATE, user: out ? null : ME, ls: out ? LS : NAMED, accounts: [{ uid: UID, email, password: PW }] });
    await go(page, base);
    assertEqual([await setting(page), await shown(page)], [false, []], 'before playing');
    await solve(page); const d = await docsOf(page);
    assertEqual([d[RECORD].username, d[RECORD].authEmail, d[NEW] && d[NEW].visible, await shown(page), await everShown(page)], [NAME, email, false, [], []], 'after a new solve');
    assertEqual(await boards(page, base), [false, false], 'boards');
    ({ ctx, page } = await nextDay(browser, base, page, ctx));
    assertEqual([await setting(page), await shown(page), await everShown(page)], [false, [], []], 'next day'); await ctx.close();
  }]),
  ['hidden results, no username known on this device: game and profile show nothing and rebuild nothing', async ({ browser, base }) => {
    const { ctx, page } = await open(browser, { docs: PRIVATE, ls: LS });
    await game(page, base); assertEqual([await setting(page), await shown(page)], ['no record', []], 'game');
    assertEqual(await profile(page, base), ['false', false], 'profile');
    await game(page, base); assertEqual([await setting(page), await shown(page), await everShown(page)], ['no record', [], []], 'game again'); await ctx.close();
  }],
  ['no record and an email address typed at login: signed out as before, nothing shown or rebuilt', async ({ browser, base }) => {
    const { ctx, page } = await open(browser, { docs: PRIVATE, user: null, ls: LS, accounts: [{ uid: UID, email: 'made.up@example.com', password: PW }] });
    await login(page, base, 'game', 'made.up@example.com'); await page.waitForTimeout(900);
    assertEqual([await setting(page), await shown(page), await everShown(page)], ['no record', [], []], 'nothing'); await ctx.close();
  }],
  ['no hidden results, or none at all: rebuilt as on, and the new result is shown', async ({ browser, base }) => {
    for(const [what, docs, before] of [['all shown', PUBLIC, ['2026-10-27_easy', '2026-10-28_easy']], ['no results', {}, []]]){
      const { ctx, page } = await open(browser, { docs, user: null, ls: LS }); await ROUTES['log in on the game page'](page, base);
      assertEqual([await setting(page), await shown(page)], [true, before], what);
      await solve(page); assertEqual(await shown(page), [...before, `${DAY}_easy`], what + ', new result'); await ctx.close();
    }
  }],
  ['brand-new account: shown by default, nothing stored about the setting', async ({ browser, base }) => {
    const { ctx, page } = await open(browser, { user: null, ls: LS, accounts: [] });
    await page.goto(base + '/game.html'); await page.waitForTimeout(900); await page.click('#account-icon-btn'); await page.click('.account-dropdown a:has-text("Create account")');
    await page.fill('#acct-username-field', 'Newbie'); await page.fill('#acct-password-field', PW); await page.click('#acct-submit-btn'); await loggedIn(page); await ready(page); await solve(page);
    const d = Object.entries(await docsOf(page)), rec = d.find(([k]) => k.startsWith('players/')), e = d.find(([k, v]) => k.startsWith('leaderboardEntries/') && v.displayName === 'Newbie');
    assertEqual([rec[1].username, 'leaderboardVisible' in rec[1], e && e[1].visible], ['Newbie', false, true], 'account'); await ctx.close();
  }],
  ['whose results they are goes by account ID only, never by name', async ({ browser, base }) => {
    for(const [docs, want] of [[result('2026-10-28', false, { uid: 'someone-else' }), true], [result('2026-10-28', false, { displayName: 'Old name' }), false]]){
      const { ctx, page } = await open(browser, { docs }); await game(page, base); assertEqual(await setting(page), want, JSON.stringify(docs)); await ctx.close();
    }
  }],
  ...FAULTS.map(fault => [`hidden results can't be looked up (${fault}): login and play work, nothing is rebuilt, filed or shown; settled once they can`, async ({ browser, base }) => {
    await Promise.all([['off', PRIVATE, false], ['never off', PUBLIC, true]].map(async ([what, docs, on]) => {
      let { ctx, page } = await open(browser, { docs, user: null, ls: LS, hiddenLookup: fault });
      const before = await (async () => { await login(page, base, 'game'); await loggedIn(page); await ready(page); return shown(page); })();
      await solve(page, fault === 'hang' ? 11500 : 1200);
      const during = async () => [await setting(page), !!(await docsOf(page))[NEW], await everShown(page)];
      assertEqual(await during(), ['no record', false, []], `${what}: meanwhile`);
      assertEqual(await page.evaluate(() => [hasRealAccount(), isTierComplete('easy')]), [true, true], `${what}: signed in, solve kept`);
      assertEqual(!!(await docsOf(page))[`scores/${UID}_${DAY}_easy`], true, `${what}: the player's own record of the solve is saved`);
      assertEqual(await profile(page, base), [null, true], `${what}: profile doesn't guess`);
      await page.goto(base + '/game.html'); await ready(page); if(fault === 'hang') await page.waitForTimeout(10500);
      assertEqual(await during(), ['no record', false, []], `${what}: a second visit changes nothing`);
      assertEqual(await shown(page), before, `${what}: older results as they were`);
      await setFake(page, { hiddenLookup: null }); await game(page, base);
      const d = await docsOf(page);
      assertEqual([await setting(page), d[NEW] && [d[NEW].visible, d[NEW].uid, d[NEW].displayName, d[NEW].timeMs > 0], await shown(page), await local(page, WAITING)], [on, [on, UID, NAME, true], on ? [...before, `${DAY}_easy`] : [], null], `${what}: settled`);
      await ctx.close();
    }));
  }]),
  ['rebuilding fails after the lookup: the result waits, and a public player is not turned private', async ({ browser, base }) => {
    const { ctx, page } = await open(browser, { docs: PUBLIC, failWritesTo: RECORD }); await game(page, base); await solve(page);
    assertEqual([await setting(page), !!(await docsOf(page))[NEW]], ['no record', false], 'meanwhile');
    await setFake(page, { failWritesTo: null }); await game(page, base);
    assertEqual([await setting(page), (await docsOf(page))[NEW].visible], [true, true], 'next visit'); await ctx.close();
  }],
  ['while the lookup is still running, nothing is shown or rebuilt', async ({ browser, base }) => {
    const { ctx, page } = await open(browser, { docs: PRIVATE, hiddenLookupMs: 3500 });
    await game(page, base); await solve(page, 100);
    assertEqual([await setting(page), await shown(page), await everShown(page)], ['no record', [], []], 'running');
    await page.waitForTimeout(8500); assertEqual([await setting(page), (await docsOf(page))[NEW].visible, await everShown(page)], [false, false, []], 'done'); await ctx.close();
  }],
  ['several rebuilds at once: one answer, one record, nothing shown', async ({ browser, base }) => {
    const { ctx, page } = await open(browser, { docs: PRIVATE, hiddenLookupMs: 300, readDelayMs: 50 });
    const other = await ctx.newPage(); await other.goto(base + '/about.html'); await page.goto(base + '/game.html'); await ready(page);
    await page.evaluate(async p => { delete window.__FAKE_FB.docs[p]; const A = window.LetterLadderAuth, u = A.getCurrentUser(); localStorage.removeItem('letterladder:leaderboardVisible:' + u.uid);
      await Promise.all([A.repairHiddenEntries(u, 'Jeff_Test'), A.ensurePlayerDoc(u, 'Jeff_Test'), A.leaderboardVisibilityFor(u, 'Jeff_Test'), A.repairHiddenEntries(u, 'Jeff_Test')]); }, RECORD);
    assertEqual([await setting(page), await shown(page), await everShown(page), await page.evaluate(p => JSON.parse(sessionStorage.getItem('__log')).filter(w => w[0] === p).length, RECORD)], [false, [], [], 2], 'state; the record was written once per loss'); await ctx.close();
  }],
  ['another device saves a record just after the lookup: it is used as it is, not overwritten', async ({ browser, base }) => {
    const mine = { username: NAME, usernameLower: 'jeff_test', createdAt: 5, leaderboardVisible: false };
    for(const go of [game, profile]){
      const { ctx, page } = await open(browser, { docs: {}, afterHiddenLookup: { [RECORD]: mine, ...PRIVATE } });
      await go(page, base); await page.waitForTimeout(500);
      assertEqual([(await docsOf(page))[RECORD], await shown(page), await everShown(page)], [mine, [], []], go === game ? 'game' : 'profile'); await ctx.close();
    }
  }],
  ['turned off elsewhere while the daily check is about to show older results: it stops', async ({ browser, base }) => {
    const rec = v => ({ [RECORD]: { username: NAME, usernameLower: 'jeff_test', createdAt: 5, leaderboardVisible: v } });
    const { ctx, page } = await open(browser, { docs: { ...rec(true), ...PRIVATE }, afterHiddenLookup: rec(false) });
    await game(page, base); assertEqual([await setting(page), await shown(page), await everShown(page)], [false, [], []], 'nothing shown'); await ctx.close();
  }],
  ['record there, setting never set, hidden results: shown again by the daily check, as before', async ({ browser, base }) => {
    const { ctx, page } = await open(browser, { docs: { [RECORD]: { username: NAME, usernameLower: 'jeff_test', createdAt: 5 }, ...PRIVATE } });
    await game(page, base); assertEqual([await setting(page) === undefined, await shown(page)], [true, ['2026-10-27_easy', '2026-10-28_easy']], 'shown'); await ctx.close();
  }],
  ['rebuilt as off, then the player turns it on in the profile: everything is shown, and new results too', async ({ browser, base }) => {
    let { ctx, page } = await open(browser, { docs: PRIVATE }); await game(page, base); assertEqual(await profile(page, base), ['false', false], 'off');
    await page.click('#leaderboard-vis-toggle'); await page.waitForTimeout(700);
    assertEqual([await setting(page), await shown(page)], [true, ['2026-10-27_easy', '2026-10-28_easy']], 'on');
    await game(page, base); await solve(page); assertEqual(await shown(page), ['2026-10-27_easy', '2026-10-28_easy', `${DAY}_easy`], 'new result'); await ctx.close();
  }],
  ['delete-account page removes the record but Firebase wants a newer login: logging in again, here or on another device, shows nothing', async ({ browser, base }) => {
    for(const where of ['here', 'another device']){
      let { ctx, page } = await open(browser, { docs: { [RECORD]: { username: NAME, usernameLower: 'jeff_test', createdAt: 5, authEmail: EMAIL, leaderboardVisible: false }, ...PRIVATE }, deleteUserErrors: ['auth/requires-recent-login'] });
      await page.goto(base + '/delete-account.html'); await page.click('#delete-account-btn'); await page.click('#confirm-yes-btn');
      await page.waitForFunction(() => /log out and back in/.test(document.getElementById('delete-message')?.textContent || ''));
      assertEqual(await setting(page), 'no record', 'record removed, account still there');
      if(where === 'here') await game(page, base);
      else { const docs = await docsOf(page); await ctx.close(); ({ ctx, page } = await open(browser, { docs, user: null, ls: LS })); await ROUTES['log in on the game page'](page, base); }
      await solve(page);
      assertEqual([await setting(page), (await docsOf(page))[NEW].visible, await shown(page), await everShown(page)], [false, false, [], []], where); await ctx.close();
    }
  }],
  ['a guest game carried over at login: filed hidden if the setting was off, waits while that is unknown, shown if it was never off', async ({ browser, base }) => {
    for(const [what, docs, hiddenLookup, want] of [['off', PRIVATE, undefined, [false, false]], ['unknown', PRIVATE, 'fail', ['no record', undefined]], ['never off', PUBLIC, undefined, [true, true]]]){
      const { ctx, page } = await open(browser, { docs, user: null, ls: LS, hiddenLookup });
      await page.goto(base + '/game.html'); await page.waitForTimeout(900); await solve(page);
      await page.keyboard.press('Escape'); await page.click('.sm-close-x', { timeout: 6000 }).catch(() => {});
      await page.click('#account-icon-btn'); await page.click('.account-dropdown a:has-text("Log in")'); await page.fill('#acct-username-field', NAME); await page.fill('#acct-password-field', PW);
      await Promise.all([page.waitForNavigation({ timeout: 20000 }), page.click('#acct-submit-btn')]); await ready(page);
      const state = async () => { const e = (await docsOf(page))[NEW]; return [await setting(page), e && e.visible]; };
      assertEqual(await state(), want, what); assertEqual(await page.evaluate(() => isTierComplete('easy')), true, what + ': the game came along');
      if(what !== 'never off') assertEqual([await shown(page), (await everShown(page)).filter(p => p.includes(UID))], [[], []], what + ': nothing shown');
      if(hiddenLookup){ await setFake(page, { hiddenLookup: null }); await game(page, base); assertEqual(await state(), [false, false], what + ': settled as off'); }
      await ctx.close();
    }
  }],
].filter((c, i) => i % parts === part - 1)).then(failed => process.exit(failed ? 1 : 0));
