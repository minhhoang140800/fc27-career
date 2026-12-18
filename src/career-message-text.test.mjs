import assert from 'node:assert/strict';
import { prettifyMessages, cleanMarkup, decodeRaw } from './career-message-text.mjs';

const strings = new Map([
  ['K_SOC', '^cmEmoji:trophy:24:24^ %1s and %2s are about to clash in the %3s match. ^COLOR_TAG:#WayToGo^'],
  ['K_INJ', '%1s has suffered a %2s injury and will be out for up to %3s.'],
  ['K_HI', '%1s, I need more games.'],
  ['LeagueName_Abbr15_31', 'Serie A Enilive'],
]);
const raw = (v, t) => '01' + [v & 255, (v >> 8) & 255, 0, 0, t].map((x) => x.toString(16).padStart(2, '0')).join('') + '01ff';
assert.deepEqual(decodeRaw(raw(350, 0x1c)), { value: 350, type: 0x1c });
assert.equal(cleanMarkup('Hi ^cmEmoji:fire:24:24^ ^cmEmoji:unknownthing:24:24^ ^X^'), 'Hi 🔥');

const ctx = { strings, teamName: (id) => ({ 21: 'Bayern München', 73: 'Paris Saint-Germain' })[id], playerName: (id) => (id === 236772 ? 'Dominik Szoboszlai' : ''), managerName: 'Minh' };
const m = prettifyMessages({
  social: [{ key: 'K_SOC', text: 'x', params: [{ type: 'team', id: 21 }, { type: 'team', id: 73 }, { raw: raw(31, 0x1c) }], comments: [] }],
  emails: [{ subjectKey: 'none', subject: 'Mr %1s', subjectParams: [], bodyKey: 'K_INJ', body: 'x', params: [{ type: 'player', id: 236772 }, { raw: raw(23, 0x1b) }, { raw: raw(5, 0x1d) }] }],
  chats: [{ messageKey: 'K_HI', message: 'x', params: [{ raw: raw(9999, 0x16) }], answers: [] }],
}, ctx);
assert.equal(m.social[0].text, '🏆 Bayern München and Paris Saint-Germain are about to clash in the Serie A Enilive match. #WayToGo');
assert.equal(m.emails[0].body, 'Dominik Szoboszlai has suffered an injury and will be out for up to 5 days.');
assert.equal(m.emails[0].subject, 'Mr Minh');
assert.equal(m.chats[0].message, 'Boss, I need more games.');
console.log('career-message-text: ok');
