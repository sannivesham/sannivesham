const fs = require('fs');
const assert = require('assert');
const vm = require('vm');

const html = fs.readFileSync('ramakoti/index.html', 'utf8');

// Extract module script
const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  console.error('Script module not found!');
  process.exit(1);
}

console.log('Script length:', scriptMatch[1].length);

// Check key elements exist
const requiredIds = [
  'authLoadingView', 'authGateView', 'writerView', 'writerForm',
  'globalCountdownVal', 'globalProgressFill', 'globalPercentText',
  'personalAvatar', 'personalUserName', 'personalCountVal',
  'ramaInput', 'submitBtn', 'spaceBtn', 'backspaceBtn',
  'syncStatusText', 'leaderboardList', 'googleSignInBtn', 'ambientCanvas'
];

requiredIds.forEach(id => {
  if (!html.includes('id="' + id + '"')) {
    console.error('Missing ID in HTML:', id);
    process.exit(1);
  }
});

console.log('All required IDs present in HTML!');

// Test parseSriramaCount & input helpers
function parseSriramaCount(text) {
  if (!text) return 0;
  const upper = text.toUpperCase();
  const normalized = upper
    .replace(/SRI\s+RAMA/g, 'SRIRAMA')
    .replace(/SRI\s+RAM\b/g, 'SRIRAMA')
    .replace(/\bSRIRAM\b/g, 'SRIRAMA');
  const words = normalized.split(/\s+/).filter(w => w === 'SRIRAMA' || w === 'RAMA');
  return words.length;
}

function isAllowedChar(ch) {
  return /^[sriramSRIRAM\s]$/.test(ch);
}

assert.strictEqual(parseSriramaCount('SRIRAMA'), 1);
assert.strictEqual(parseSriramaCount('srirama'), 1);
assert.strictEqual(parseSriramaCount('SRI RAMA'), 1);
assert.strictEqual(parseSriramaCount('sri rama'), 1);
assert.strictEqual(parseSriramaCount('RAMA'), 1);
assert.strictEqual(parseSriramaCount('SRIRAMA SRIRAMA'), 2);
assert.strictEqual(parseSriramaCount('XYZ'), 0);

['S', 'R', 'I', 'A', 'M', 's', 'r', 'i', 'a', 'm', ' '].forEach(ch => {
  assert(isAllowedChar(ch), `Allowed char failed: ${ch}`);
});
['B', 'C', 'X', '1', '2', '!'].forEach(ch => {
  assert(!isAllowedChar(ch), `Disallowed char should fail: ${ch}`);
});
console.log('Parser and character validation checks: PASSED!');

// Full Sandboxed VM End-to-End Execution of Real Script
(async () => {
  const transformed = scriptMatch[1]
    .replace(/import\s+\{\s*db,\s*auth\s*\}\s+from\s+['"][^'"]+['"];?/g, 'const { db, auth } = __stubs.config;')
    .replace(/import\s+\{([\s\S]*?)\}\s+from\s+['"][^'"]*firebase-firestore\.js['"];?/g, 'const {$1} = __stubs.firestore;')
    .replace(/import\s+\{([\s\S]*?)\}\s+from\s+['"][^'"]*firebase-auth\.js['"];?/g, 'const {$1} = __stubs.auth;');

  const elements = {};
  const makeEl = (id, extra = {}) => {
    const listeners = {};
    const el = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      placeholder: '',
      type: extra.type || '',
      style: {},
      dataset: {},
      classList: {
        _set: new Set(),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        contains(c) { return this._set.has(c); }
      },
      width: 800,
      height: 600,
      offsetWidth: 100,
      getContext() {
        return { clearRect() {}, beginPath() {}, arc() {}, fill() {}, fillStyle: '' };
      },
      getBoundingClientRect() {
        return { left: 100, top: 100, width: 200, height: 40 };
      },
      focus() {},
      addEventListener(evt, fn) {
        (listeners[evt] ||= []).push(fn);
      },
      dispatch(evt, evObj = {}) {
        (listeners[evt] || []).forEach(fn => fn({
          preventDefault() {},
          target: el,
          ...evObj
        }));
      }
    };
    elements[id] = el;
    return el;
  };

  requiredIds.forEach(id => makeEl(id, id === 'submitBtn' ? { type: 'submit' } : {}));

  const virtualCharButtons = ['S', 'R', 'I', 'R', 'A', 'M', 'A'].map((ch, idx) => {
    const btn = makeEl(`vbtn_${idx}_${ch}`);
    btn.dataset.char = ch;
    return btn;
  });

  const setDocCalls = [];
  let failNextUserWrite = false;
  let authCb = null;
  let userSnapCb = null;
  let globalSnapCb = null;
  let lbSnapCb = null;
  let usersSnapCb = null;
  let nativeTriggerCount = 0;

  let storedUserDoc = { name: 'Web Bhakta', ramakotiCount: 5 };

  const __stubs = {
    config: { db: { __db: true }, auth: { __auth: true } },
    firestore: {
      doc: (_db, col, id) => ({ path: `${col}/${id}`, col, id }),
      collection: (_db, col) => ({ col }),
      query: (c) => c,
      orderBy: () => ({}),
      limit: () => ({}),
      increment: (n) => ({ __inc: n }),
      serverTimestamp: () => ({ __ts: true }),
      getDoc: async (ref) => {
        if (ref.path === 'users/u123') {
          return { exists: () => true, data: () => ({ ...storedUserDoc }) };
        }
        return { exists: () => false, data: () => ({}) };
      },
      setDoc: async (ref, data) => {
        if (failNextUserWrite && ref.path === 'users/u123') {
          failNextUserWrite = false;
          throw new Error('Simulated offline failure');
        }
        if (ref.path === 'users/u123' && data.ramakotiCount && data.ramakotiCount.__inc) {
          storedUserDoc.ramakotiCount += data.ramakotiCount.__inc;
        }
        setDocCalls.push({ path: ref.path, data });
      },
      onSnapshot: (target, cb) => {
        if (target.path === 'ramakoti/global') globalSnapCb = cb;
        else if (target.path && target.path.startsWith('users/')) userSnapCb = cb;
        else if (target.col === 'ramakoti_leaderboard') lbSnapCb = cb;
        else if (target.col === 'users') usersSnapCb = cb;
        return () => {};
      }
    },
    auth: {
      GoogleAuthProvider: function() {
        this.setCustomParameters = () => {};
      },
      signInWithPopup: async () => {},
      signInWithRedirect: async () => {},
      signInWithCredential: async () => {},
      onAuthStateChanged: (_auth, cb) => { authCb = cb; }
    }
  };

  const localStore = {};
  const timers = [];
  const sandbox = {
    __stubs,
    console,
    Math,
    Date,
    Number,
    JSON,
    Map,
    Array,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    alert: () => {},
    navigator: {},
    localStorage: {
      getItem: (k) => (k in localStore ? localStore[k] : null),
      setItem: (k, v) => { localStore[k] = String(v); },
      removeItem: (k) => { delete localStore[k]; }
    },
    document: {
      visibilityState: 'visible',
      body: { appendChild() {} },
      createElement: () => makeEl('dyn_' + Math.random()),
      getElementById: (id) => elements[id] || null,
      querySelector: () => makeEl('banner'),
      querySelectorAll: (sel) => (sel === '.rk-key-btn[data-char]' ? virtualCharButtons : []),
      addEventListener: () => {}
    },
    window: {
      innerWidth: 1024,
      innerHeight: 768,
      AndroidBridge: {
        triggerGoogleSignIn: () => { nativeTriggerCount++; }
      },
      addEventListener: () => {}
    },
    addEventListener: () => {}
  };

  vm.runInNewContext(transformed, sandbox);
  console.log('JavaScript Syntax & Boot Check: PASSED!');

  // 1. Test AndroidBridge sign-in trigger
  elements.googleSignInBtn.dispatch('click');
  assert.strictEqual(nativeTriggerCount, 1, 'AndroidBridge.triggerGoogleSignIn must be invoked in Android WebView');

  // 2. Simulate logged-in devotee + initial Firestore state
  assert(typeof authCb === 'function', 'onAuthStateChanged callback must register');
  globalSnapCb({ exists: () => true, data: () => ({ completedCount: 10 }) });
  authCb({ uid: 'u123', displayName: 'Rama Devotee', email: 'rama@example.com', photoURL: '' });
  userSnapCb({ exists: () => true, data: () => ({ ...storedUserDoc }) });

  assert.strictEqual(elements.authGateView.style.display, 'none', 'Auth gate should hide once logged in');
  assert.strictEqual(elements.writerView.style.display, 'block', 'Writer view should display once logged in');
  assert.strictEqual(elements.personalCountVal.textContent, '5', 'Initial personal count must load as 5');
  assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,990', 'Initial remaining count must load as 99,99,990');

  // 3. Submit "SRIRAMA" via Enter key
  elements.ramaInput.value = 'SRIRAMA';
  elements.ramaInput.dispatch('keydown', { key: 'Enter', code: 'Enter', keyCode: 13 });
  assert.strictEqual(elements.personalCountVal.textContent, '6', 'Personal count must increment to 6 after Enter');
  assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,989', 'Remaining must decrement to 99,99,989');
  assert(elements.leaderboardList.innerHTML.includes('Web Bhakta'), 'Leaderboard must render user profile name');

  // 4. Submit "SRI RAMA" via Space key
  elements.ramaInput.value = 'SRI RAMA';
  elements.ramaInput.dispatch('keydown', { key: ' ', code: 'Space', keyCode: 32 });
  assert.strictEqual(elements.personalCountVal.textContent, '7', 'Personal count must increment to 7 after Space');

  // 5. Mobile IME trailing space input
  elements.ramaInput.value = 'SRIRAMA ';
  elements.ramaInput.dispatch('input');
  assert.strictEqual(elements.personalCountVal.textContent, '8', 'Personal count must increment to 8 on mobile trailing space');
  assert.strictEqual(elements.ramaInput.value, '', 'Input must clear after valid submission');

  // 6. Virtual keys + backspace + form submit
  virtualCharButtons.forEach(b => b.dispatch('click', { pointerType: 'touch' }));
  assert.strictEqual(elements.ramaInput.value, 'SRIRAMA', 'Virtual buttons should spell SRIRAMA');
  elements.backspaceBtn.dispatch('click');
  assert.strictEqual(elements.ramaInput.value, 'SRIRAM', 'Backspace should trim last char');
  virtualCharButtons[6].dispatch('click'); // add 'A'
  elements.writerForm.dispatch('submit');
  assert.strictEqual(elements.personalCountVal.textContent, '9', 'Personal count must increment to 9 on form submit');

  // 7. Flush Firestore batch save and verify atomic increments + leaderboard sync
  let flushTimer = [...timers].reverse().find(t => t.ms === 350);
  assert(flushTimer, 'Batch save timer must be scheduled');
  await flushTimer.fn();
  assert(setDocCalls.some(c => c.path === 'users/u123' && c.data.ramakotiCount.__inc === 4), 'Must increment users/{uid} by 4');
  assert(setDocCalls.some(c => c.path === 'ramakoti/global' && c.data.completedCount.__inc === 4), 'Must increment ramakoti/global by 4');
  assert(setDocCalls.some(c => c.path === 'ramakoti_leaderboard/u123' && c.data.count === 9), 'Must sync leaderboard count = 9');
  assert.strictEqual(elements.syncStatusText.textContent, '✓ భద్రపరచబడింది', 'Sync status must confirm save');

  // 8. Test offline write failure recovery (count must NOT be lost!)
  failNextUserWrite = true;
  elements.ramaInput.value = 'SRIRAMA';
  elements.writerForm.dispatch('submit');
  assert.strictEqual(elements.personalCountVal.textContent, '10', 'Personal count must show 10 optimistically');
  flushTimer = [...timers].reverse().find(t => t.ms === 350);
  await flushTimer.fn();
  assert.strictEqual(elements.personalCountVal.textContent, '10', 'Personal count must remain 10 during retry');
  // Retry flush now that network recovered
  flushTimer = [...timers].reverse().find(t => t.ms === 350);
  await flushTimer.fn();
  assert.strictEqual(storedUserDoc.ramakotiCount, 10, 'Retry must persist pending count to Firestore');

  // 9. Verify server leaderboard reset clears stale entries cleanly
  authCb(null);
  lbSnapCb({ docs: [] });
  usersSnapCb({ docs: [] });
  assert(elements.leaderboardList.innerHTML.includes('ఇంకా ఎవరూ నామలేఖనం ప్రారంభించలేదు'), 'Leaderboard must clear cleanly on empty snapshot');

  console.log('End-to-End Runtime Submission, Virtual Keys, Offline Retry & Sync Test: PASSED!');
})().catch(err => {
  console.error('Ramakoti Runtime Verification: FAILED!', err);
  process.exit(1);
});
