/*
 * 사이트 빌드
 *   logs/*.html (Roll20에서 저장한 로그)
 *     → _site/data/sessions/<id>.json  (세션별 정리된 로그)
 *     → _site/data/index.json          (전체 목록)
 *     + index.html, session.html, css/, js/ 복사
 *
 * 실행: npm run build
 * GitHub Actions에서 자동으로 돌아가므로 보통은 직접 실행할 필요 없음
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = ['index.html', 'session.html', 'css', 'js'];

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new Error(`${path.basename(file)} 형식이 잘못됐어요: ${e.message}`);
  }
}

function makeId(log) {
  const first = log.messages[0];
  const date = (log.startedAt || '').slice(0, 10).replace(/-/g, '') || 'nodate';
  const tail = (first ? first.id : Math.random().toString(36)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toLowerCase();
  return `${date}-${tail}`;
}

function summarize(log) {
  const speakers = new Map();
  let privateCount = 0;
  for (const m of log.messages) {
    if (m.private) privateCount++;
    if (!m.speaker) continue;
    const s = speakers.get(m.speaker) || { name: m.speaker, isGM: m.isGM, avatar: null, count: 0 };
    s.count++;
    if (!s.avatar && m.avatar) s.avatar = m.avatar;
    speakers.set(m.speaker, s);
  }
  return {
    speakers: [...speakers.values()].sort((a, b) => b.count - a.count),
    privateCount
  };
}

async function copyStatic(outDir) {
  for (const item of STATIC) {
    const src = path.join(ROOT, item);
    try {
      await fs.cp(src, path.join(outDir, item), { recursive: true });
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  await fs.writeFile(path.join(outDir, '.nojekyll'), '');
}

/**
 * @param {object} opts
 * @param {(html: string) => Promise<object>|object} opts.parse  Roll20 HTML → 로그
 */
export async function build({ parse, root = ROOT } = {}) {
  const config = await readJson(path.join(root, 'site.config.json'), {});
  const defaults = Object.assign({ privateMessages: 'toggle' }, config.defaults || {});
  const perFile = config.sessions || {};

  const logsDir = path.join(root, 'logs');
  const outDir = path.join(root, '_site');
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(path.join(outDir, 'data', 'sessions'), { recursive: true });

  let files = [];
  try {
    files = (await fs.readdir(logsDir)).filter((f) => /\.html?$/i.test(f)).sort();
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }

  const index = [];
  const usedIds = new Set();
  for (const file of files) {
    const opt = Object.assign({}, defaults, perFile[file] || {});
    if (opt.hidden) {
      console.log(`  - 건너뜀 (hidden): ${file}`);
      continue;
    }
    const html = await fs.readFile(path.join(logsDir, file), 'utf8');
    let log;
    try {
      log = await parse(html);
    } catch (e) {
      console.error(`  ✗ 파싱 실패: ${file}\n    ${e.stack || e}`);
      process.exitCode = 1;
      continue;
    }
    if (!log.messages.length) {
      console.warn(`  ! 메시지가 없어요: ${file}`);
      continue;
    }

    // privateMessages: "toggle"(기본, 사이트에서 켜고 끔) | "remove"(아예 뺌)
    if (opt.privateMessages === 'remove') {
      log.messages = log.messages.filter((m) => !m.private);
    }

    let id = opt.id || makeId(log);
    while (usedIds.has(id)) id += '-2';
    usedIds.add(id);

    const { speakers, privateCount } = summarize(log);
    const meta = {
      id,
      title: opt.title || log.titleWithoutTags || log.title || file,
      roll20Title: log.title,
      tags: opt.tags || log.tags || [],
      system: opt.system || null,
      summary: opt.summary || null,
      hiddenSpeakers: opt.hiddenSpeakers || [],
      startedAt: log.startedAt,
      endedAt: log.endedAt,
      messageCount: log.messages.length,
      privateCount,
      speakers: speakers.map(({ name, isGM, avatar, count }) => ({ name, isGM, avatar, count })),
      source: log.source,
      file
    };

    await fs.writeFile(
      path.join(outDir, 'data', 'sessions', `${id}.json`),
      JSON.stringify({ ...meta, messages: log.messages })
    );
    index.push(meta);
    const miss = (log.warnings && log.warnings.missingImages) || [];
    console.log(`  ✓ ${file} → ${id} (${log.messages.length}개${privateCount ? `, 비공개 ${privateCount}개` : ''}${miss.length ? `, 못 찾은 이미지 ${miss.length}개` : ''})`);
  }

  index.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  await fs.writeFile(
    path.join(outDir, 'data', 'index.json'),
    JSON.stringify({ siteTitle: config.siteTitle || 'TRPG 로그 아카이브', description: config.description || '', builtAt: new Date().toISOString(), sessions: index }, null, 2)
  );
  await copyStatic(outDir);
  console.log(`완료: 세션 ${index.length}개 → _site/`);
  return index;
}

// jsdom으로 브라우저 DOM을 흉내 내서 같은 파서를 그대로 사용
async function jsdomParse() {
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('');
  globalThis.DOMParser = window.DOMParser;
  await import(pathToFileURL(path.join(ROOT, 'js', 'roll20-parser.js')).href);
  return (html) => globalThis.Roll20Parser.parse(html);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('로그 빌드 시작');
  build({ parse: await jsdomParse() }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
