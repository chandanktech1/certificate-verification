const pdf = require('pdf-parse');
const fs = require('fs');

const PROVIDERS = [
  { name: 'Coursera', patterns: ['coursera.org/verify', 'coursera.org/account/accomplishments'] },
  { name: 'Credly', patterns: ['credly.com/badges', 'credly.com/earner'] },
  { name: 'Udemy', patterns: ['udemy.com/certificate', 'ude.my/'] },
  { name: 'Cisco', patterns: ['certmetrics.com', 'cisco.com/c/en/us/training-events'] },
  { name: 'Google', patterns: ['google.accredible.com', 'googlecloud.credential.net'] },
  { name: 'AWS', patterns: ['aws.amazon.com/verification', 'credly.com'] },
  { name: 'Microsoft', patterns: ['learn.microsoft.com/en-us/users', 'credential.net'] },
  { name: 'Accredible', patterns: ['credential.net'] },
  { name: 'Acclaim', patterns: ['youracclaim.com'] },
  { name: 'Badgr', patterns: ['badgr.com'] },
  { name: 'Udacity', patterns: ['confirm.udacity.com', 'graduation.udacity.com'] },
  { name: 'LinkedIn', patterns: ['linkedin.com/learning/certificate'] },
  { name: 'HackerRank', patterns: ['hackerrank.com/certificates'] },
  { name: 'freeCodeCamp', patterns: ['freecodecamp.org/certification'] },
  { name: 'Skilljar', patterns: ['verify.skilljar.com'] },
  { name: 'Simplilearn', patterns: ['simplilearn.com/skillup-certificate'] },
];

const GENERIC_KEYWORDS = ['verify', 'certificate', 'credential', 'badge', 'validation'];

function cleanUrl(url) {
  return url
    .replace(/[)}\]>.,;!'"]+$/, '')
    .replace(/\s+/g, '');
}

async function extractTextFromPDF(filePath) {
  const buffer = fs.readFileSync(filePath);
  const data = await pdf(buffer);
  return data.text;
}

function extractUrls(text) {
  const regex = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)/g;
  const raw = text.match(regex) || [];
  return [...new Set(raw.map(cleanUrl))];
}

function identifyProvider(url) {
  const lower = url.toLowerCase();
  for (const provider of PROVIDERS) {
    if (provider.patterns.some(p => lower.includes(p))) {
      return provider.name;
    }
  }
  if (GENERIC_KEYWORDS.some(kw => lower.includes(kw))) {
    return 'Unknown';
  }
  return null;
}

function findVerificationUrl(urls) {
  for (const url of urls) {
    const provider = identifyProvider(url);
    if (provider) return { url, provider };
  }
  return null;
}

async function checkUrlReachable(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 CertificateVerifier/1.0',
        'Accept': 'text/html',
      },
    });

    if (res.ok) return 'VERIFIED';

    if (res.status === 405) {
      const getRes = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 CertificateVerifier/1.0',
          'Accept': 'text/html',
        },
      });
      return getRes.ok ? 'VERIFIED' : 'FAILED';
    }

    return 'FAILED';
  } catch {
    return 'FAILED';
  } finally {
    clearTimeout(timeout);
  }
}

async function autoVerifyCertificate(filePath, certificate) {
  try {
    const text = await extractTextFromPDF(filePath);
    const urls = extractUrls(text);
    const match = findVerificationUrl(urls);

    if (!match) {
      return {
        status: 'NOT_FOUND',
        verificationUrl: null,
        provider: null,
        checkedAt: new Date(),
      };
    }

    const status = await checkUrlReachable(match.url);

    return {
      status,
      verificationUrl: match.url,
      provider: match.provider,
      checkedAt: new Date(),
    };
  } catch (err) {
    console.error('Auto verification failed:', err.message);
    return {
      status: 'NOT_FOUND',
      verificationUrl: null,
      provider: null,
      checkedAt: new Date(),
    };
  }
}

module.exports = { autoVerifyCertificate };
