import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// crash.js is a classic browser script, so load it into a sandbox.
const context = vm.createContext({});
vm.runInContext(readFileSync(new URL('../js/crash.js', import.meta.url), 'utf8'), context);
const classify = context.classifyCollision;
const T = 3.25;   // overlap distance for a sedan

test('driving into a vehicle ahead is a front hit', () => assert.equal(classify(3.5, -1.2, 3.1, -1.2, T), 'front'));
test('being run into from behind is a rear hit', () => assert.equal(classify(-3.5, -1.2, -3.1, -1.2, T), 'rear'));
test('steering into a vehicle alongside is a side hit', () => assert.equal(classify(0.5, 0.2, 0.4, -0.2, T), 'side'));
test('clipping a corner is a side hit', () => assert.equal(classify(3.4, -0.15, 3.1, -0.15, T), 'side'));
test('a clean pass is no hit', () => assert.equal(classify(1, 0.3, -1, 0.3, T), null));
test('continuing contact is not a new hit', () => assert.equal(classify(1, -0.5, 0.8, -0.5, T), null));
test('a very fast head-on cannot tunnel through', () => assert.equal(classify(4, -1.2, -4, -1.2, T), 'front'));
