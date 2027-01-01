// BCS Target — self-updating job circulars (no human in the loop).
// Accuracy rules: ONLY official Teletalk recruitment portals are read;
// a circular is included only if its deadline is printed on the official
// page in the exact "[Deadline: DD Mon YYYY ...]" format, parses to a
// real date, is today-or-later (Asia/Dhaka) and within 180 days.
// Any fetch/parse failure skips that source — nothing is guessed.
// Verified static baseline below is merged in (rich titles/post counts);
// live items with same host+deadline defer to the static entry.
// PRIVATE circulars: skill.jobs only (robots.txt Allow: /; /api/ not used).
// A private item is included only if its detail page carries schema.org
// JobPosting JSON-LD with title, hiringOrganization.name and a real
// validThrough deadline (today-or-later Asia/Dhaka, within 180 days).
// Bdjobs skipped (SPA + undocumented API, robots disallows data paths),
// Chakri.com skipped (origin unreachable, HTTP 523 at build time).
"use strict";

const SOURCES = [
  { host: "bpsc.teletalk.com.bd", org: "বাংলাদেশ সরকারি কর্ম কমিশন (BPSC)" },
  { host: "sbc.teletalk.com.bd", org: "সাধারণ বীমা কর্পোরেশন" },
  { host: "lged.teletalk.com.bd", org: "স্থানীয় সরকার প্রকৌশল অধিদপ্তর (LGED)" },
  { host: "ccffd.teletalk.com.bd", org: "বন অধিদপ্তর" },
  { host: "minlandir.teletalk.com.bd", org: "ভূমি মন্ত্রণালয়" },
  { host: "biwtc.teletalk.com.bd", org: "বাংলাদেশ অভ্যন্তরীণ নৌপরিবহন কর্পোরেশন (BIWTC)" },
  { host: "dpe.teletalk.com.bd", org: "প্রাথমিক শিক্ষা অধিদপ্তর" },
  { host: "ciid.teletalk.com.bd", org: "কাস্টমস গোয়েন্দা ও তদন্ত অধিদপ্তর" },
  { host: "dga.teletalk.com.bd", org: "সরকারি আবাসন পরিদপ্তর" },
  { host: "ntrca.teletalk.com.bd", org: "বেসরকারি শিক্ষক নিবন্ধন ও প্রত্যয়ন কর্তৃপক্ষ (NTRCA)" },
];

// Verified baseline (checked 2027-01-01). Expired entries auto-drop.
const STATIC = [
  {"deadline":"2027-01-04","link":"https://jobs.bwdb.gov.bd","org":"বাংলাদেশ পানি উন্নয়ন বোর্ড (BWDB)","posts":879,"published":"2026-11-25","title":"সহকারী পরিচালক, ওয়ার্ক অ্যাসিস্ট্যান্টসহ ৪টি পদে নিয়োগ"},
  {"deadline":"2027-01-05","link":"https://sbc.teletalk.com.bd","org":"সাধারণ বীমা কর্পোরেশন","posts":199,"published":"2026-12-09","title":"অফিস সহকারী কাম-কম্পিউটার মুদ্রাক্ষরিক, গাড়িচালক ও এমএলএসএস পদে নিয়োগ"},
  {"deadline":"2027-01-11","link":"https://erecruitment.bb.org.bd","org":"বাংলাদেশ ব্যাংক","posts":150,"published":"2026-11-26","title":"সহকারী পরিচালক (Assistant Director) পদে নিয়োগ — আবেদনের সময় বাড়ানো হয়েছে"},
  {"deadline":"2027-01-12","link":"https://minlandir.teletalk.com.bd","org":"ভূমি মন্ত্রণালয়","posts":302,"published":"2026-12-08","title":"সার্ভেয়ার পদে নিয়োগ"},
  {"deadline":"2027-01-14","link":"https://lged.teletalk.com.bd","org":"স্থানীয় সরকার প্রকৌশল অধিদপ্তর (LGED)","posts":263,"published":"2026-12-08","title":"হিসাবরক্ষক, উচ্চমান সহকারী ও সার্ভেয়ার পদে নিয়োগ"},
  {"deadline":"2027-01-14","link":"https://ccffd.teletalk.com.bd","org":"বন অধিদপ্তর","posts":345,"published":"2026-12-21","title":"সাঁটমুদ্রাক্ষরিক, অফিস সহকারী ও অফিস সহায়কসহ ৫টি পদে নিয়োগ"},
  {"deadline":"2027-01-17","link":"https://erecruitment.bb.org.bd","org":"বাংলাদেশ ব্যাংক","posts":18,"published":"2026-12-15","title":"সহকারী পরিচালক (গবেষণা) পদে নিয়োগ — অর্থনীতিতে স্নাতক (সম্মান)"},
  {"deadline":"2027-01-19","link":"https://ciid.teletalk.com.bd","org":"কাস্টমস গোয়েন্দা ও তদন্ত অধিদপ্তর","posts":108,"published":"2026-12-14","title":"সিপাইসহ ৯ ধরনের পদে নিয়োগ"},
  {"deadline":"2027-01-20","link":"https://bpsc.teletalk.com.bd","org":"বাংলাদেশ সরকারি কর্ম কমিশন (BPSC)","posts":973,"published":"2026-12-20","title":"নন-ক্যাডার সম্মিলিত নিয়োগ (৯ম–১২তম গ্রেড, বিজ্ঞপ্তি ১২৪–১৫৬/২০২৬)"},
  {"deadline":"2027-01-28","link":"https://biwtc.teletalk.com.bd","org":"বাংলাদেশ অভ্যন্তরীণ নৌপরিবহন কর্পোরেশন (BIWTC)","posts":132,"published":"2026-12-22","title":"গাড়িচালক ও নিরাপত্তা প্রহরী পদে নিয়োগ"},
  {"deadline":"2027-01-31","link":"https://dga.teletalk.com.bd","org":"সরকারি আবাসন পরিদপ্তর","posts":66,"published":"2026-12-21","title":"অফিস সহকারী কাম-কম্পিউটার মুদ্রাক্ষরিকসহ ৫ ধরনের পদে নিয়োগ"},
  {"deadline":"2027-01-31","link":"https://bpsc.teletalk.com.bd","org":"বাংলাদেশ সরকারি কর্ম কমিশন (BPSC)","posts":700,"published":"2026-12-29","title":"৫২তম বিশেষ বিসিএস — প্রশাসন ও পুলিশ ক্যাডারে নিয়োগ (আবেদন ১০–৩১ জানুয়ারি)"}
];

const MONTHS = {jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};

function dhakaToday() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" }); // YYYY-MM-DD
}
function validDeadline(iso, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(iso + "T00:00:00Z"), t = new Date(today + "T00:00:00Z");
  if (isNaN(d)) return false;
  const days = (d - t) / 864e5;
  return days >= 0 && days <= 180;
}
// Extract printed deadlines: [Deadline: 05 Jan 2027 04:59:59 PM]
function parseDeadlines(html) {
  const out = [];
  const re = /\[Deadline:\s*(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/g;
  let m;
  while ((m = re.exec(html))) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon === undefined) continue;
    const day = +m[1], year = +m[3];
    const d = new Date(Date.UTC(year, mon, day));
    if (d.getUTCDate() !== day || d.getUTCMonth() !== mon) continue; // real date only
    out.push(d.toISOString().slice(0, 10));
  }
  return [...new Set(out)];
}
// Ongoing-circular sublinks (between "Ongoing Circular" and "Previous Circular")
function parseOngoingLinks(html, host) {
  const start = html.search(/Ongoing Circular/i);
  if (start < 0) return [];
  let section = html.slice(start);
  const prev = section.search(/Previous Circular/i);
  if (prev > 0) section = section.slice(0, prev);
  const links = [];
  const re = /href="([^"]+)"/g; let m;
  while ((m = re.exec(section))) {
    try {
      const u = new URL(m[1], "https://" + host + "/");
      // Path must belong to this org (e.g. /sbc2026/ on sbc.*), not a
      // cross-hosted circular of another org (e.g. /msw2026/ on sbc.*).
      if (u.hostname === host && u.pathname.toLowerCase().startsWith("/" + host.split(".")[0])
          && !/\.(pdf|php)$/i.test(u.pathname))
        links.push(u.href);
    } catch (e) { /* skip bad href */ }
  }
  return [...new Set(links)].slice(0, 5);
}
function parseDated(text) {
  const m = /Dated:?\s*(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/i.exec(text || "");
  if (!m) return "";
  const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
  if (mon === undefined) return "";
  const d = new Date(Date.UTC(+m[3], mon, +m[1]));
  return isNaN(d) ? "" : d.toISOString().slice(0, 10);
}

async function fetchText(url) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 BCS-Target-Circulars" } });
    if (!r.ok) return null;
    const text = await r.text();
    return text.length > 500 ? text : null;
  } catch (e) { return null; } finally { clearTimeout(to); }
}

async function liveFromSource(src, today) {
  const home = await fetchText("https://" + src.host + "/");
  if (!home) return [];
  const items = [];
  // Case A: portal home itself is the application page with printed deadline.
  for (const dl of parseDeadlines(home)) {
    if (validDeadline(dl, today))
      items.push({ title: "নিয়োগ বিজ্ঞপ্তি — অনলাইনে আবেদন চলছে", org: src.org,
        posts: null, deadline: dl, published: "", link: "https://" + src.host, type: "public" });
  }
  // Case B: Ongoing Circular list -> each subpage must print its own deadline.
  if (!items.length) {
    for (const link of parseOngoingLinks(home, src.host)) {
      const page = await fetchText(link);
      if (!page) continue;
      for (const dl of parseDeadlines(page)) {
        if (validDeadline(dl, today))
          items.push({ title: "নিয়োগ বিজ্ঞপ্তি — অনলাইনে আবেদন চলছে", org: src.org,
            posts: null, deadline: dl, published: parseDated(home), link, type: "public" });
      }
    }
  }
  return items;
}


// ---------- PRIVATE circulars (skill.jobs, JSON-LD JobPosting) ----------
const PRIVATE_LIST = "https://skill.jobs/browse-jobs";
const PRIVATE_MAX = 15, PRIVATE_FETCH_MAX = 30;
// Graduate-relevant roles only; skip internships/sales-floor noise.
const PRIVATE_KEEP = /officer|executive|manager|bank|ngo|telecom|accounts?|finance|admin|human resource|\bhr\b|management trainee|trainee officer|engineer|developer|software|\bit\b|data|analyst|coordinator|supervisor|assistant|teacher|lecturer|audit|credit|marketing executive/i;
const PRIVATE_SKIP = /intern|sales representative|delivery|rider|driver|cleaner|security guard|waiter|cook|tailor|operator \(machine/i;

function parseSkillJobLinks(html) {
  const links = [];
  const re = /href="(\/jobs\/[a-z0-9-]+)"/gi; let m;
  while ((m = re.exec(html))) links.push("https://skill.jobs" + m[1]);
  return [...new Set(links)].slice(0, PRIVATE_FETCH_MAX);
}
function parseJobPosting(html, link) {
  const re = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) {
    let d; try { d = JSON.parse(m[1]); } catch (e) { continue; }
    if (!d || d["@type"] !== "JobPosting") continue;
    const title = String(d.title || "").trim();
    const org = String((d.hiringOrganization && d.hiringOrganization.name) || "").trim();
    const deadline = String(d.validThrough || "").slice(0, 10);
    const published = String(d.datePosted || "").slice(0, 10);
    const posts = Number.isInteger(d.totalJobOpenings) && d.totalJobOpenings > 0 ? d.totalJobOpenings : null;
    if (!title || !org) return null; // never guess title/company
    return { title, org, posts, deadline, published, link, type: "private" };
  }
  return null;
}
async function livePrivate(today) {
  const list = await fetchText(PRIVATE_LIST);
  if (!list) return [];
  const links = parseSkillJobLinks(list);
  const found = [];
  for (let i = 0; i < links.length; i += 8) { // small batches: no timeouts
    const settled = await Promise.allSettled(links.slice(i, i + 8).map(async link => {
      const page = await fetchText(link);
      return page ? parseJobPosting(page, link) : null;
    }));
    found.push(...settled.flatMap(r => r.status === "fulfilled" && r.value ? [r.value] : []));
  }
  const items = found
    .filter(c => validDeadline(c.deadline, today)
      && PRIVATE_KEEP.test(c.title + " " + c.org)
      && !PRIVATE_SKIP.test(c.title));
  items.sort((a, b) => a.deadline.localeCompare(b.deadline));
  const perOrg = {}, out = [];
  for (const c of items) { // max 3 per company: no single-org flood
    const k = c.org.toLowerCase();
    perOrg[k] = (perOrg[k] || 0) + 1;
    if (perOrg[k] <= 3) out.push(c);
    if (out.length >= PRIVATE_MAX) break;
  }
  return out;
}

function hostOf(link) { try { return new URL(link).hostname; } catch (e) { return ""; } }

async function collect() {
  const today = dhakaToday();
  const [pubSettled, privSettled] = await Promise.allSettled([
    Promise.allSettled(SOURCES.map(s => liveFromSource(s, today))),
    livePrivate(today),
  ]);
  const live = pubSettled.status === "fulfilled"
    ? pubSettled.value.flatMap(r => r.status === "fulfilled" ? r.value : []) : [];
  const priv = privSettled.status === "fulfilled" ? privSettled.value : [];
  const merged = [];
  const seen = new Set();
  // Public: static (verified, richer) first, then live discoveries.
  for (const c of [...STATIC, ...live]) {
    if (!c.title || !validDeadline(c.deadline, today)) continue;
    const host = hostOf(c.link);
    if (!/(^|\.)teletalk\.com\.bd$|(^|\.)gov\.bd$|(^|\.)bb\.org\.bd$/.test(host)) continue;
    const key = host + "|" + c.deadline;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ ...c, type: "public" });
  }
  // Private: skill.jobs links only, dedupe by title+org+deadline, capped.
  let privCount = 0;
  for (const c of priv) {
    if (privCount >= PRIVATE_MAX) break;
    if (!c.title || !c.org || !validDeadline(c.deadline, today)) continue;
    if (hostOf(c.link) !== "skill.jobs") continue;
    const key = "priv|" + c.title.toLowerCase() + "|" + c.org.toLowerCase() + "|" + c.deadline;
    if (seen.has(key)) continue;
    seen.add(key); privCount++;
    merged.push({ ...c, type: "private" });
  }
  merged.sort((a, b) => a.deadline.localeCompare(b.deadline));
  return merged;
}

module.exports = async (req, res) => {
  let items;
  try { items = await collect(); }
  catch (e) { items = STATIC.filter(c => validDeadline(c.deadline, dhakaToday())); }
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).send(JSON.stringify(items));
};
module.exports._test = { parseDeadlines, parseOngoingLinks, parseDated, validDeadline, collect, STATIC, SOURCES, parseSkillJobLinks, parseJobPosting, livePrivate };
