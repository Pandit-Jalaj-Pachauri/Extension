/**
 * Default website categorization rules and domain normalization.
 * User-defined overrides always take precedence over these defaults.
 */

const DEFAULT_DOMAIN_CATEGORIES = {
  // Productive
  'github.com': 'productive',
  'gitlab.com': 'productive',
  'bitbucket.org': 'productive',
  'leetcode.com': 'productive',
  'geeksforgeeks.org': 'productive',
  'hackerrank.com': 'productive',
  'codeforces.com': 'productive',
  'stackoverflow.com': 'productive',
  'stackexchange.com': 'productive',
  'developer.mozilla.org': 'productive',
  'docs.python.org': 'productive',
  'nodejs.org': 'productive',
  'reactjs.org': 'productive',
  'react.dev': 'productive',
  'coursera.org': 'productive',
  'edx.org': 'productive',
  'udemy.com': 'productive',
  'khanacademy.org': 'productive',
  'notion.so': 'productive',
  'figma.com': 'productive',
  'linear.app': 'productive',
  'docs.google.com': 'productive',
  'drive.google.com': 'productive',
  'scholar.google.com': 'productive',
  'arxiv.org': 'productive',
  'kaggle.com': 'productive',
  'w3schools.com': 'productive',
  'freecodecamp.org': 'productive',

  // Distracting
  'instagram.com': 'distracting',
  'tiktok.com': 'distracting',
  'facebook.com': 'distracting',
  'twitter.com': 'distracting',
  'x.com': 'distracting',
  'threads.net': 'distracting',
  'snapchat.com': 'distracting',
  'netflix.com': 'distracting',
  'twitch.tv': 'distracting',
  'primevideo.com': 'distracting',
  'disneyplus.com': 'distracting',
  'hulu.com': 'distracting',
  '9gag.com': 'distracting',
  'pinterest.com': 'distracting',
  'buzzfeed.com': 'distracting',

  // Neutral (configurable by user)
  'youtube.com': 'neutral',
  'reddit.com': 'neutral',
  'google.com': 'neutral',
  'bing.com': 'neutral',
  'duckduckgo.com': 'neutral',
  'wikipedia.org': 'neutral',
  'mail.google.com': 'neutral',
  'outlook.live.com': 'neutral',
  'linkedin.com': 'neutral',
  'medium.com': 'neutral',
  'quora.com': 'neutral'
};

const PRODUCTIVE_KEYWORDS = [
  'docs.',
  'documentation',
  'wiki.',
  'learn.',
  'academy',
  'edu',
  'dev.'
];

function normalizeDomain(rawDomain) {
  if (!rawDomain || typeof rawDomain !== 'string') return '';
  let cleaned = rawDomain.trim().toLowerCase();
  cleaned = cleaned.replace(/^https?:\/\//, '');
  cleaned = cleaned.split('/')[0];
  cleaned = cleaned.split('?')[0];
  cleaned = cleaned.split('#')[0];
  cleaned = cleaned.split(':')[0];
  cleaned = cleaned.replace(/^www\./, '');
  return cleaned;
}

function getDefaultCategoryForDomain(rawDomain) {
  const domain = normalizeDomain(rawDomain);
  if (!domain) return 'neutral';

  if (DEFAULT_DOMAIN_CATEGORIES[domain]) {
    return DEFAULT_DOMAIN_CATEGORIES[domain];
  }

  // Subdomain suffix lookup (e.g.gist.github.com -> github.com)
  const parts = domain.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (DEFAULT_DOMAIN_CATEGORIES[parent]) {
      return DEFAULT_DOMAIN_CATEGORIES[parent];
    }
  }

  if (domain.endsWith('.edu') || domain.endsWith('.ac.uk') || domain.endsWith('.edu.in')) {
    return 'productive';
  }

  for (const kw of PRODUCTIVE_KEYWORDS) {
    if (domain.startsWith(kw) || domain.includes(`.${kw}`)) {
      return 'productive';
    }
  }

  return 'neutral';
}

module.exports = {
  DEFAULT_DOMAIN_CATEGORIES,
  normalizeDomain,
  getDefaultCategoryForDomain
};
