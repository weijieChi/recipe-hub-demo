import { versions } from 'node:process';
import { expect, it } from 'vitest';
import { checkRuntime } from '../../src/check-runtime.js';

it('runs the test suite on a supported Node.js runtime', () => {
  expect(() => {
    checkRuntime(versions.node);
  }).not.toThrow();
});

it.each(['22.14.0', '25.0.0', '240.0.0'])('rejects Node.js %s', (version) => {
  expect(() => {
    checkRuntime(version);
  }).toThrow('requires Node.js 24.x');
});
