const fs = require('fs');

const html = fs.readFileSync('ramakoti/index.html', 'utf8');

// Extract script
const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  console.error('Script module not found!');
  process.exit(1);
}

console.log('Script length:', scriptMatch[1].length);

// Check key elements exist
const requiredIds = [
  'authGateView', 'writerView', 'globalCountdownVal', 'globalProgressFill',
  'globalPercentText', 'personalAvatar', 'personalUserName', 'personalCountVal',
  'ramaInput', 'submitBtn', 'spaceBtn', 'backspaceBtn', 'leaderboardList',
  'googleSignInBtn'
];

requiredIds.forEach(id => {
  if (!html.includes('id="' + id + '"')) {
    console.error('Missing ID in HTML:', id);
    process.exit(1);
  }
});

console.log('All required IDs present in HTML!');

// Test parseSriramaCount logic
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

console.log('Test SRIRAMA:', parseSriramaCount('SRIRAMA') === 1 ? 'PASS' : 'FAIL');
console.log('Test srirama:', parseSriramaCount('srirama') === 1 ? 'PASS' : 'FAIL');
console.log('Test SRI RAMA:', parseSriramaCount('SRI RAMA') === 1 ? 'PASS' : 'FAIL');
console.log('Test sri rama:', parseSriramaCount('sri rama') === 1 ? 'PASS' : 'FAIL');
console.log('Test RAMA:', parseSriramaCount('RAMA') === 1 ? 'PASS' : 'FAIL');
console.log('Test SRIRAMA SRIRAMA:', parseSriramaCount('SRIRAMA SRIRAMA') === 2 ? 'PASS' : 'FAIL');
console.log('Test Invalid XYZ:', parseSriramaCount('XYZ') === 0 ? 'PASS' : 'FAIL');

// Test isAllowedChar and sanitizeInput
function isAllowedChar(ch) {
  return /^[sriramSRIRAM\s]$/.test(ch);
}
function sanitizeInput(str) {
  return str.toUpperCase().replace(/[^SRIAM\s]/g, '');
}

console.log('Allowed chars:');
['S', 'R', 'I', 'A', 'M', 's', 'r', 'i', 'a', 'm', ' '].forEach(ch => {
  if (!isAllowedChar(ch)) {
    console.error('FAIL on allowed char:', ch);
    process.exit(1);
  }
});

['B', 'C', 'X', '1', '2', '!'].forEach(ch => {
  if (isAllowedChar(ch)) {
    console.error('FAIL: should NOT allow char:', ch);
    process.exit(1);
  }
});

console.log('All char checks PASSED!');

// Verify JS Module Syntax AND Execute Real Submission Flow in Sandboxed VM
const assert = require('assert');
const vm = require('vm');

try {
  // Rewrite static ES module imports to sandboxed stubs so we execute the REAL script
  const transformed = scriptMatch[1]
    .replace(/import\s+\{\s*db,\s*auth\s*\}\s+from\s+['"][^'"]+['"];?/g, 'const { db, auth } = __stubs.config;')
    .replace(/import\s+\{([\s\S]*?)\}\s+from\s+['"][^'"]*firebase-firestore\.js['"];?/g, 'const {$1} = __stubs.firestore;')
    .replace(/import\s+\{([\s\S]*?)\}\s+from\s+['"][^'"]*firebase-auth\.js['"];?/g, 'const {$1} = __stubs.auth;');

  const elements = {};
  const makeEl = (id) => {
    const listeners = {};
    const el = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      placeholder: '',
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
        if (!listeners[evt]) listeners[evt] = [];
        listeners[evt].push(fn);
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

  requiredIds.concat(['ambientCanvas']).forEach(makeEl);
  const virtualBtnS = makeEl('btn_S');
  virtualBtnS.dataset.char = 'S';

  const setDocCalls = [];
  let authCb = null;
  let userSnapCb = null;
  let globalSnapCb = null;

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
      getDoc: async () => ({ exists: () => false }),
      setDoc: async (ref, data) => { setDocCalls.push({ path: ref.path, data }); },
      onSnapshot: (ref, cb) => {
        if (ref.path === 'ramakoti/global') globalSnapCb = cb;
        if (ref.path && ref.path.startsWith('users/')) userSnapCb = cb;
        return () => {};
      }
    },
    auth: {
      GoogleAuthProvider: function() {},
      signInWithPopup: async () => {},
      onAuthStateChanged: (_auth, cb) => { authCb = cb; }
    }
  };

  const timers = [];
  const docListeners = {};
  const winListeners = {};
  const sandbox = {
    __stubs,
    console,
    Math,
    Date,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    alert: () => {},
    navigator: {},
    document: {
      visibilityState: 'visible',
      body: { appendChild() {} },
      createElement: () => makeEl('dyn_' + Math.random()),
      getElementById: (id) => elements[id] || null,
      querySelector: () => makeEl('banner'),
      querySelectorAll: (sel) => (sel === '.rk-key-btn[data-char]' ? [virtualBtnS] : []),
      addEventListener: (evt, fn) => { (docListeners[evt] ||= []).push(fn); }
    },
    window: {
      innerWidth: 1024,
      innerHeight: 768,
      addEventListener: (evt, fn) => { (winListeners[evt] ||= []).push(fn); }
    },
    addEventListener: (evt, fn) => { (winListeners[evt] ||= []).push(fn); }
  };

  vm.runInNewContext(transformed, sandbox);
  console.log('JavaScript Syntax & Boot Check: PASSED!');

  // Simulate Firebase state + Signed-in Devotee
  assert(typeof authCb === 'function', 'onAuthStateChanged callback must register');
  globalSnapCb({ exists: () => true, data: () => ({ completedCount: 10 }) });
  authCb({ uid: 'u123', displayName: 'Rama Devotee', email: 'rama@example.com', photoURL: '' });
  userSnapCb({ exists: () => true, data: () => ({ name: 'Web Bhakta', ramakotiCount: 5 }) });

  assert.strictEqual(elements.personalCountVal.textContent, '5', 'Initial personal count must load as 5');
  assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,990', 'Initial remaining must reflect 1,00,00,000 - 10');

  // 1. Submit "SRIRAMA" via Enter key
  elements.ramaInput.value = 'SRIRAMA';
  elements.ramaInput.dispatch('keydown', { key: 'Enter', code: 'Enter', keyCode: 13 });
  assert.strictEqual(elements.personalCountVal.textContent, '6', 'Personal count must increment to 6 after Enter');
  assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,989', 'Remaining count must decrement to 99,99,989');
  assert(elements.leaderboardList.innerHTML.includes('Web Bhakta'), 'Leaderboard must render user profile name');
  assert(elements.leaderboardList.innerHTML.includes('lbScore_u123'), 'Leaderboard must render user score element');

  // 2. Submit "SRI RAMA" via Space key
  elements.ramaInput.value = 'SRI RAMA';
  elements.ramaInput.dispatch('keydown', { key: ' ', code: 'Space', keyCode: 32 });
  assert.strictEqual(elements.personalCountVal.textContent, '7', 'Personal count must increment to 7 after Space');

  // 3. Submit via virtual Submit button
  elements.ramaInput.value = 'SRIRAMA';
  elements.submitBtn.dispatch('click');
  assert.strictEqual(elements.personalCountVal.textContent, '8', 'Personal count must increment to 8 after submit button click');

  // 4. Flush scheduled Firestore batch save and verify writes
  const flushTimer = timers.reverse().find(t => t.ms === 600);
  assert(flushTimer, 'Batch save timer must be scheduled');
  (async () => {
    await flushTimer.fn();
    assert(setDocCalls.some(c => c.path === 'users/u123' && c.data.ramakotiCount.__inc === 3), 'Must increment users/{uid} ramakotiCount by 3');
    assert(setDocCalls.some(c => c.path === 'ramakoti/global' && c.data.completedCount.__inc === 3), 'Must increment ramakoti/global by 3');
    assert(setDocCalls.some(c => c.path === 'ramakoti_leaderboard/u123' && c.data.count === 8), 'Must sync leaderboard count = 8');
    console.log('End-to-End Runtime Submission & Sync Test: PASSED!');
  })();
} catch (err) {
  console.error('Ramakoti Runtime Verification: FAILED!', err);
  process.exit(1);
}

