import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEmail, emailError } from '../email-validation.js';
test('practical public email addresses preserve local parts and normalize the domain', () => {
 for (const [input, expected] of [
  ['  Name.Surname+campaign@MAIL.Example.CO.UK  ', 'Name.Surname+campaign@mail.example.co.uk'],
  ["o'neil@example.com", "o'neil@example.com"],
  ['a@xn--bcher-kva.de', 'a@xn--bcher-kva.de'],
  ['a'.repeat(64) + '@example.com', 'a'.repeat(64) + '@example.com'],
 ]) { assert.equal(normalizeEmail(input), expected); assert.equal(emailError(input), ''); }
});
test('rejects incomplete, multiple, injected and structurally invalid mailboxes', () => {
 for (const input of [null, undefined, 12, '', ' ', 'a@localhost', 'a@exam ple.com', 'a@.com', 'a@example.c', 'a@example.123', 'a@-example.com', 'a@example-.com', 'a@ex_ample.com', 'a@' + 'x'.repeat(64) + '.com', 'a..b@example.com', '.a@example.com', 'a.@example.com', 'a b@example.com', 'a@example.com,b@example.com', 'a@example.com\n', 'a@example.com\r\nBcc:x@example.com', 'a\u0000@example.com', 'a'.repeat(65) + '@example.com']) {
  assert.equal(normalizeEmail(input), null, String(input)); assert.ok(emailError(input));
 }
});
