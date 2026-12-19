// Turns the raw career message templates (e-mails, social posts, player chats) into readable text:
// player/team ids -> names, coded values (league, stadium, days, position, manager) -> words,
// ^cmEmoji:x^ / ^COLOR_TAG:#x^ markup -> emoji / hashtag.

const EMOJI = {
  trophy: '🏆', smile: '😊', shocked: '😱', thumbsup: '👍', thumbsdown: '👎', fire: '🔥', ball: '⚽', stars: '✨',
  stars_eyes: '🤩', tongue: '😛', eyes: '👀', brokenheart: '💔', angry: '😠', pray: '🙏', grin: '😁', heart: '❤️',
  speechless: '😶', cry: '😢', redcard: '🟥', celebration: '🎉', laughing: '😆', upward_stats: '📈', rotfl: '🤣',
  surprised: '😮', rage: '😡', neutral: '😐', dissapointed: '😞', disappointed: '😞', suspicious: '🤨', clap: '👏',
  muscle: '💪', goal: '⚽', star: '⭐', wink: '😉', sad: '🙁', cool: '😎', thinking: '🤔', yellowcard: '🟨'
};

// FC position ids (teamplayerlinks / formations)
const POS = ['GK', 'SW', 'RWB', 'RB', 'RCB', 'CB', 'LCB', 'LB', 'LWB', 'RDM', 'CDM', 'LDM', 'RM', 'RCM', 'CM', 'LCM', 'LM',
  'RAM', 'CAM', 'LAM', 'RF', 'CF', 'LF', 'RW', 'RS', 'ST', 'LS', 'LW'];

export const USER_MANAGER_ID = 9999;

// raw param = 01 | value:u32 LE | type:u8 | 01 FF
export function decodeRaw(raw) {
  if (typeof raw !== 'string' || raw.length < 12) return null;
  const b = raw.match(/../g).map((h) => parseInt(h, 16));
  return { value: (b[1] | (b[2] << 8) | (b[3] << 16)) + b[4] * 0x1000000, type: b[5] };
}

export function cleanMarkup(text) {
  return String(text ?? '')
    .replace(/\^cmEmoji:([a-z_]+)(?::\d+)*\^/gi, (_, n) => EMOJI[n.toLowerCase()] ?? '')
    .replace(/\^COLOR_TAG:([^^]*)\^/gi, '$1')
    .replace(/\^[^^\s]{1,40}\^/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,!?])/g, '$1')
    .trim();
}

export function makeResolver({ strings = new Map(), teamName = () => '', playerName = () => '', leagueName = () => '', managerName = '' } = {}) {
  const str = (k) => strings.get(k);
  const team = (id) => teamName(id) || str(`TeamName_Abbr15_${id}`) || str(`TeamName_${id}`) || 'a rival club';
  const player = (id) => playerName(id) || 'a player';
  const league = (id) => leagueName(id) || str(`LeagueName_Abbr15_${id}`) || str(`LeagueName_${id}`) || 'league';
  return function value(p) {
    if (!p) return null;
    if (p.type === 'player') return player(p.id);
    if (p.type === 'team') return team(p.id);
    const r = decodeRaw(p.raw);
    if (!r) return null;
    switch (r.type) {
      case 0x00: return String(r.value);
      case 0x07: return new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(r.value);
      case 0x0d: return POS[r.value] ?? 'new position';
      case 0x11: return team(r.value);
      case 0x12: case 0x13: case 0x14: return r.value === USER_MANAGER_ID ? (managerName || 'the boss') : 'the manager';
      case 0x16: return r.value === USER_MANAGER_ID ? 'Boss' : 'Boss';
      case 0x1a: return str(`StadiumName_${r.value}`) || 'stadium';
      case 0x1b: return ''; // injury kind (enum order unknown)
      case 0x1c: return league(r.value);
      case 0x1d: return `${r.value} ${r.value === 1 ? 'day' : 'days'}`;
      default: return null;
    }
  };
}

// Re-render one template; falls back to the already rendered text when the template is unknown.
export function renderMessage(strings, key, params, fallback, value) {
  const template=key&&(strings.get(key)||strings.get(key.toLowerCase()));
  const source = template || fallback;
  if (!source) return '';
  let text;
  if (template || !params?.length) {
    text = String(source).replace(/%(\d+)[sd]/g, (ph, n) => { const v = value(params?.[Number(n) - 1]); return v == null ? '…' : v; });
  } else text = String(source).replace(/%\d+[sd]/g, '…');
  // ids already substituted by the first pass (fallback text)
  if (!template) for (const p of params || []) if (p.type) text = text.replace(new RegExp(`\\b${p.id}\\b`), value(p));
  return cleanMarkup(text).replace(/\ba (injury)\b/g, 'an $1');
}

export function prettifyMessages(messages, ctx) {
  const strings = ctx.strings || new Map();
  const value = makeResolver(ctx);
  // some e-mails keep no params in the save: at least address the user by name
  const R = (key, params, fb) => renderMessage(strings, key, params, fb, value)
    .replace(/\b(Mr|Mrs|Ms) …/g, ctx.managerName ? `$1 ${ctx.managerName}` : 'Boss');
  return {
    ...messages,
    emails: (messages.emails || []).map((x) => ({ ...x, subject: R(x.subjectKey, x.subjectParams, x.subject), body: R(x.bodyKey, x.params, x.body) })),
    social: (messages.social || []).map((x) => ({ ...x, text: R(x.key, x.params, x.text),
      comments: (x.comments || []).map((c) => ({ ...c, text: R(c.key, c.params, c.text) })) })),
    chats: (messages.chats || []).map((x) => ({ ...x, message: R(x.messageKey, x.params, x.message),
      answers: (x.answers || []).map((a) => ({ ...a, text: R(a.key, a.params, a.text) })) }))
  };
}
