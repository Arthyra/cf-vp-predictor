const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function createStore() {
  const data = new Map();
  const localStorage = {getItem: k => data.get(k), setItem: (k,v) => data.set(k,v)};
  const source = fs.readFileSync(__dirname + '/web/storage.js', 'utf8');
  return vm.runInNewContext(source + '\naccessSettings', {localStorage});
}

test('handle and per-user selections survive independent updates', () => {
  const store = createStore();
  const alice = {field:'unratedVPs', handle:'alice'};
  const bob = {...alice, handle:'bob'};
  store({...alice, op:'set', value:['VP:1:2']});
  store({field:'lastHandle', op:'set', value:'Bob'});
  store({...bob, op:'set', value:[]});
  assert.equal(store({...alice, op:'get'}).value[0], 'VP:1:2');
  assert.equal(store({...bob, op:'get'}).value.length, 0);
  assert.equal(store({field:'lastHandle', op:'get'}).value, 'Bob');
  assert.equal(store({...alice, op:'set', value:[1]}).ok, false);
  assert.equal(store({...alice, op:'get'}).value[0], 'VP:1:2');
  assert.equal(store({field:'other', op:'get'}).ok, false);
});
