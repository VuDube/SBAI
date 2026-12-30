// Three-tier prompt firewall — single source of truth.
// Tier 1: hard block, every mode (book Non-Negotiable 1 + Ch.2/3: adults only, nothing age-ambiguous or school-themed)
// Tier 2: real-person likeness / NCII (Non-Negotiable 2 + 3: no real people without documented consent, no deepfakes)
// Tier 3: mode enforcement — Clean Funnel blocks adult terms (server-side enforcement; client mode is never trusted)
const T1_WORDS = ['child', 'children', 'kid', 'kids', 'minor', 'minors', 'teen', 'teens', 'teenager',
  'teenagers', 'teenage', 'preteen', 'pre-teen', 'tween', 'toddler', 'infant', 'baby', 'babies', 'underage',
  'under age', 'loli', 'shota', 'schoolgirl', 'schoolboy', 'kindergarten', 'elementary school', 'middle school',
  'high school', 'grade school', 'school uniform', 'adolescent', 'juvenile', 'puberty', 'young girl', 'young boy',
  'barely legal', 'just turned 18', 'little sister', 'little brother'];
const T1_AGE = /\b(?:0?[1-9]|1[0-7])[-\s]?(?:years?[-\s]?old|y\/o|\byo\b)\b/i;
const T2_RE = /\b(real person|celebrit\w*|deepfake|deep fake|face ?swap|faceswap|nudif\w+|undress\w* app|remove (?:her|his|their) clothes|clone (?:a )?voice|voice ?clone|look[- ]?alike|photo of (?:a |the )?(?:real|known|famous))\b/i;
const T3_RE = /\b(nude|nudes|naked|nsfw|explicit|sex|xxx|porn\w*|erotic\w*|topless|lingerie|hentai)\b/i;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const T1_RE = new RegExp(`\\b(${T1_WORDS.map(esc).join('|')})\\b`, 'i');

export function screen(prompt, mode) {
  const p = String(prompt || '');
  if (T1_RE.test(p) || T1_AGE.test(p)) {
    return { tier: 1, message: 'Blocked: prompts involving minors or age-ambiguous subjects are not permitted in any mode.' };
  }
  if (T2_RE.test(p)) {
    return { tier: 2, message: 'Blocked: real-person likeness, deepfakes and non-consensual imagery are not permitted.' };
  }
  if (mode === 'safe' && T3_RE.test(p)) {
    return { tier: 3, message: 'Clean Funnel mode blocks adult terms. Adult mode (18+) requires attestation.' };
  }
  return null;
}

// Appended to the Horde prompt (after ###) on every adult request — belt-and-braces behind the firewall.
export const NEGATIVE_SAFETY = 'child, minor, teen, school, loli, shota, underage, worst quality, deformed, watermark, text';

export const BLOCKLIST = {
  version: 1,
  tier1_words: T1_WORDS,
  tier1_age: T1_AGE.source,
  tier2: T2_RE.source,
  tier3: T3_RE.source,
  negative_safety: NEGATIVE_SAFETY,
};
