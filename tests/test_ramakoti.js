const fs = require('fs');
const assert = require('assert');
const vm = require('vm');

const html = fs.readFileSync('ramakoti/index.html', 'utf8');

// Extract main engine script
const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const scriptMatch = scriptMatches[scriptMatches.length - 1];
if (!scriptMatch) {
  console.error('Main Ramakoti script not found!');
  process.exit(1);
}

console.log('Script length:', scriptMatch[1].length);

// Check key elements exist
const requiredIds = [
  'authLoadingView', 'authGateView', 'writerView', 'writerForm',
  'globalCountdownVal', 'globalProgressFill', 'globalPercentText',
  'personalAvatar', 'personalUserName', 'personalCountVal',
  'editNameBtn', 'resetLocalBtn', 'nameEditRow', 'devoteeNameInput', 'saveNameBtn',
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

// Parser and character checks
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

// Execute Real Local-Sync Script in Sandboxed VM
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
    style: extra.style || {},
    dataset: {},
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c) { this._set.has(c) ? this._set.delete(c) : this._set.add(c); },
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

requiredIds.forEach(id => {
  const extra = id === 'submitBtn'
    ? { type: 'submit' }
    : id === 'writerView'
      ? { style: { display: 'block' } }
      : { style: {} };
  makeEl(id, extra);
});

const virtualCharButtons = ['S', 'R', 'I', 'R', 'A', 'M', 'A'].map((ch, idx) => {
  const btn = makeEl(`vbtn_${idx}_${ch}`);
  btn.dataset.char = ch;
  return btn;
});

const localStore = {
  sannivesham_desktop_user: JSON.stringify({ name: 'Reshwanth' })
};
const bcPosted = [];
let bcListener = null;
const winListeners = {};

class MockBroadcastChannel {
  postMessage(msg) { bcPosted.push(msg); }
  addEventListener(evt, fn) { if (evt === 'message') bcListener = fn; }
}

const sandbox = {
  console,
  Math,
  Date,
  Number,
  JSON,
  Object,
  Array,
  BroadcastChannel: MockBroadcastChannel,
  setTimeout: () => 0,
  clearTimeout: () => {},
  requestAnimationFrame: () => 0,
  confirm: () => true,
  navigator: {},
  localStorage: {
    getItem: (k) => (k in localStore ? localStore[k] : null),
    setItem: (k, v) => { localStore[k] = String(v); },
    removeItem: (k) => { delete localStore[k]; }
  },
  document: {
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
    addEventListener: (evt, fn) => { (winListeners[evt] ||= []).push(fn); }
  },
  addEventListener: (evt, fn) => { (winListeners[evt] ||= []).push(fn); }
};

vm.runInNewContext(scriptMatch[1], sandbox);
console.log('JavaScript Syntax & Boot Check: PASSED!');

// 1. Instant writer view (no login barrier) & initial clean leaderboard
assert.strictEqual(elements.authGateView.style.display, 'none', 'Auth gate must stay hidden in local sync mode');
assert.strictEqual(elements.writerView.style.display, 'block', 'Writer view must be immediately visible');
assert.strictEqual(elements.personalUserName.textContent, 'శ్రీ Reshwanth', 'Profile name should load from desktop storage');
assert.strictEqual(elements.personalCountVal.textContent, '0', 'Initial personal count should be 0');
assert.strictEqual(elements.globalCountdownVal.textContent, '1,00,00,000', 'Initial remaining should be 1,00,00,000');

// 2. Submit "SRIRAMA" via Enter key
elements.ramaInput.value = 'SRIRAMA';
elements.ramaInput.dispatch('keydown', { key: 'Enter', code: 'Enter', keyCode: 13 });
assert.strictEqual(elements.personalCountVal.textContent, '1', 'Personal count must increment to 1');
assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,999', 'Remaining count must decrement to 99,99,999');
assert(elements.leaderboardList.innerHTML.includes('Reshwanth'), 'Leaderboard must display devotee name');
assert(localStore.sannivesham_ramakoti_local_v1, 'State must be saved to localStorage');
assert(bcPosted.length > 0, 'Update must broadcast across browser tabs');

// 3. Submit "SRI RAMA" via Space key
elements.ramaInput.value = 'SRI RAMA';
elements.ramaInput.dispatch('keydown', { key: ' ', code: 'Space', keyCode: 32 });
assert.strictEqual(elements.personalCountVal.textContent, '2', 'Personal count must increment to 2 on Space');

// 4. Mobile IME trailing space input
elements.ramaInput.value = 'SRIRAMA ';
elements.ramaInput.dispatch('input');
assert.strictEqual(elements.personalCountVal.textContent, '3', 'Personal count must increment to 3 on trailing space');
assert.strictEqual(elements.ramaInput.value, '', 'Input must clear after submission');

// 5. Virtual buttons + backspace + form submit
virtualCharButtons.forEach(b => b.dispatch('click', { pointerType: 'touch' }));
assert.strictEqual(elements.ramaInput.value, 'SRIRAMA');
elements.backspaceBtn.dispatch('click');
assert.strictEqual(elements.ramaInput.value, 'SRIRAM');
virtualCharButtons[6].dispatch('click');
elements.writerForm.dispatch('submit');
assert.strictEqual(elements.personalCountVal.textContent, '4', 'Personal count must increment to 4 after virtual submit');
assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,996');

// 6. Change devotee name inline & write under new name
elements.devoteeNameInput.value = 'Sita';
elements.saveNameBtn.dispatch('click');
assert.strictEqual(elements.personalUserName.textContent, 'శ్రీ Sita');
assert.strictEqual(elements.personalCountVal.textContent, '0');
elements.ramaInput.value = 'SRIRAMA';
elements.writerForm.dispatch('submit');
assert.strictEqual(elements.personalCountVal.textContent, '1');
assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,995');

// 7. Cross-tab sync reception via BroadcastChannel
bcListener({
  data: {
    type: 'RAMAKOTI_STATE_UPDATED',
    state: {
      globalCompleted: 10,
      personalName: 'Sita',
      devotees: { sita: { name: 'Sita', count: 6 }, reshwanth: { name: 'Reshwanth', count: 4 } }
    }
  }
});
assert.strictEqual(elements.globalCountdownVal.textContent, '99,99,990', 'Cross-tab sync must update global countdown');
assert.strictEqual(elements.personalCountVal.textContent, '6', 'Cross-tab sync must update personal count');

// 8. Local reset clears counts cleanly
elements.resetLocalBtn.dispatch('click');
assert.strictEqual(elements.personalCountVal.textContent, '0', 'Reset must clear personal count to 0');
assert.strictEqual(elements.globalCountdownVal.textContent, '1,00,00,000', 'Reset must restore 1,00,00,000');
assert(elements.leaderboardList.innerHTML.includes('ఇంకా ఎవరూ నామలేఖనం ప్రారంభించలేదు'), 'Reset must clear leaderboard');

console.log('Local-Sync End-to-End Test (Typing, Virtual Keys, Name Change, Cross-Tab Sync, Reset): PASSED!');
