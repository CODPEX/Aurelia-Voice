export function shouldRespond(text, keywords) {
  if (!Array.isArray(keywords) || keywords.length === 0) return true;
  const haystack = String(text ?? '').toLocaleLowerCase();
  return keywords.some((keyword) => keyword && haystack.includes(String(keyword).toLocaleLowerCase()));
}

export function buildChatMessages({ systemPrompt, history = [], userText }) {
  return [
    { role: 'system', content: systemPrompt },
    ...history.map((message) => ({ role: message.role, content: message.content })),
    { role: 'user', content: userText },
  ];
}

export function appendHistoryTurn(history, userText, assistantText, maxRounds) {
  history.push({ role: 'user', content: userText }, { role: 'assistant', content: assistantText });
  const maxMessages = Math.max(0, Number(maxRounds) || 0) * 2;
  if (maxMessages === 0) history.length = 0;
  else if (history.length > maxMessages) history.splice(0, history.length - maxMessages);
  return history;
}

/**
 * Convert typical model Markdown into something that sounds natural through TTS.
 * Long answers are cut at a sentence boundary instead of mid-sentence.
 */
export function formatSpeech(input, maxChars = 500) {
  let text = String(input ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '';

  text = text
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, ' $1 ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/[^\s]+/g, ' 链接 ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+[.)、]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~`]+/g, '')
    .replace(/\n+/g, '，')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s+([，。！？；：])/g, '$1')
    .replace(/([，。！？；：])\s+/g, '$1')
    .replace(/，([。！？；：])/g, '$1')
    .replace(/([。！？])，/g, '$1')
    .replace(/，{2,}/g, '，')
    .trim();

  const limit = Math.max(20, Number(maxChars) || 500);
  const chars = Array.from(text);
  if (chars.length <= limit) return text;

  const slice = chars.slice(0, limit - 1).join('');
  const boundary = Math.max(...['。', '！', '？', '；', '.', '!', '?', ';', '，', ','].map((mark) => slice.lastIndexOf(mark)));
  const cut = boundary >= Math.floor((limit - 1) * 0.55) ? slice.slice(0, boundary + 1) : slice;
  return `${cut.replace(/[，,、；;：:\s]+$/u, '')}…`;
}

export function previewText(text, length = 120) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  return chars.length > length ? `${chars.slice(0, length).join('')}…` : clean;
}
