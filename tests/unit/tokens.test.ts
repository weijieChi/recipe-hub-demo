import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { expect, it } from 'vitest';
import { issueAccess, verifyAccess } from '../../src/modules/auth/tokens.js';

it('rejects invalid signatures, algorithms, incomplete claims and expiry', () => {
  const secret = randomUUID();
  const { token } = issueAccess(secret, randomUUID(), randomUUID(), randomUUID());
  const valid = verifyAccess(token, secret);
  expect(() => verifyAccess(token, randomUUID())).toThrow('登入憑證無效');
  expect(() => verifyAccess(jwt.sign(valid, secret, { algorithm: 'HS384' }), secret)).toThrow('登入憑證無效');
  for (const patch of [{ iss: 'other' }, { aud: 'other' }, { rtid: 'wrong' }, { exp: valid.exp + 1 },
    { securityStamp: undefined }, { sub: undefined }, { jti: undefined }]) {
    const invalid = jwt.sign({ ...valid, ...patch }, secret);
    expect(() => verifyAccess(invalid, secret)).toThrow('登入憑證無效');
  }
  const expired = jwt.sign({ ...valid, iat: valid.iat - 601, exp: valid.exp - 601 }, secret);
  expect(() => verifyAccess(expired, secret)).toThrow('登入憑證已過期');
});
