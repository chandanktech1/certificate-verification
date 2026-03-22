const pdf = require('pdf-parse');
const fs = require('fs');
const puppeteer = require('puppeteer');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');

const PROVIDERS = [
  { name: 'Coursera', patterns: ['coursera.org/verify', 'coursera.org/account/accomplishments'] },
  { name: 'Credly', patterns: ['credly.com/badges', 'credly.com/earner'] },
  { name: 'Udemy', patterns: ['udemy.com/certificate', 'ude.my/'] },
  { name: 'Cisco', patterns: ['certmetrics.com', 'cisco.com/c/en/us/training-events'] },
  { name: 'Google', patterns: ['google.accredible.com', 'googlecloud.credential.net'] },
  { name: 'AWS', patterns: ['aws.amazon.com/verification', 'cp.certmetrics.com'] },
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
  { name: 'Infosys Springboard', patterns: ['verify.onwingspan.com', 'infosysspringboard.onwingspan.com'] },
  { name: 'NPTEL', patterns: ['nptel.ac.in', 'archive.nptel.ac.in'] },
  { name: 'IBM', patterns: ['ibm.com/training', 'youracclaim.com'] },
  { name: 'Oracle', patterns: ['oracle.com/education', 'certview.oracle.com'] },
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

function extractUrlsFromText(text) {
  const regex = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)/g;
  const raw = text.match(regex) || [];
  return raw.map(cleanUrl);
}

async function extractDataFromQRCodes(filePath) {
  const result = { urls: [], credentials: [] };

  try {
    const { pdf: convert } = await import('pdf-to-img');
    const pages = await convert(filePath, { scale: 2.0 });

    for await (const pageBuffer of pages) {
      const png = PNG.sync.read(pageBuffer);
      const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);

      if (code?.data) {
        const decoded = code.data.trim();
        if (decoded.startsWith('http')) {
          result.urls.push(cleanUrl(decoded));
        } else if (decoded.startsWith('{') && decoded.includes('credentialSubject')) {
          try {
            result.credentials.push(JSON.parse(decoded));
          } catch (e) {}
        }
      }
    }
  } catch (err) {
    console.error('QR extraction failed:', err.message);
  }

  return result;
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

async function checkUrlReachable(url, certificateName) {
  let browser;
  try {
    browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });
    const page = await browser.newPage();

    // Set a realistic user agent
    await page.setUserAgent('Mozilla/5.0 CertificateVerifier/1.0');

    // Go to the URL and wait for network to be idle (SPA rendering completed)
    const response = await page.goto(url, { waitUntil: 'networkidle2', timeout: 15000 });

    if (response && !response.ok() && response.status() !== 405) {
      // 405 Method Not Allowed could happen if it doesn't like GET but is reachable
      await browser.close();
      return 'FAILED';
    }

    // Extract all visible text from the body after JS has executed
    const textContent = await page.evaluate(() => document.body.innerText || document.documentElement.innerText);
    await browser.close();

    const cleanText = textContent.toLowerCase().replace(/\s+/g, ' ');

    if (certificateName) {
      const cleanName = certificateName.toLowerCase().replace(/\s+/g, ' ');
      if (!cleanText.includes(cleanName)) {
        console.warn(`Name mismatch: URL ${url} does not contain name ${certificateName}`);
        return 'FAILED';
      }
    }

    return 'VERIFIED';
  } catch (err) {
    if (browser) await browser.close();
    console.error(`Verification fetch failed for ${url}:`, err.message);
    return 'FAILED';
  }
}

async function autoVerifyCertificate(filePath, certificate) {
  try {
    const [text, qrData] = await Promise.all([
      extractTextFromPDF(filePath),
      extractDataFromQRCodes(filePath),
    ]);

    // 1. Check for W3C Verifiable Credentials encoded directly in QR
    if (qrData.credentials.length > 0) {
      const cred = qrData.credentials[0];
      const subject = cred.credentialSubject || {};
      const issuedTo = (subject.issuedTo || subject.name || '').toLowerCase().replace(/\s+/g, ' ');
      
      let providerName = 'W3C Verifiable Credential';
      if (JSON.stringify(cred).includes('onwingspan.com')) providerName = 'Infosys Springboard';
      
      // Secure local name check
      if (certificate && certificate.name) {
        const myName = certificate.name.toLowerCase().replace(/\s+/g, ' ');
        if (!issuedTo.includes(myName) && !myName.includes(issuedTo)) {
          console.warn(`Local QR Name mismatch. Found: ${issuedTo}, Expected: ${myName}`);
          return { status: 'FAILED', verificationUrl: 'Embedded QR Data', provider: providerName, checkedAt: new Date() };
        }
      }
      return { status: 'VERIFIED', verificationUrl: 'Embedded QR Data', provider: providerName, checkedAt: new Date() };
    }

    // 2. Fallback to extracting URLs for HTML validation
    const textUrls = extractUrlsFromText(text);
    const allUrls = [...new Set([...qrData.urls, ...textUrls])];

    const match = findVerificationUrl(allUrls);

    if (!match) {
      return {
        status: 'NOT_FOUND',
        verificationUrl: null,
        provider: null,
        checkedAt: new Date(),
      };
    }

    const status = await checkUrlReachable(match.url, certificate.name);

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
