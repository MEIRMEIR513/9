#!/usr/bin/env node
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const PORT = Number.parseInt(process.env.PORT || '8080', 10);
const VIDEO_ROOT = path.resolve(process.env.VIDEO_ROOT || path.join(os.homedir(), 'Videos'));
const MAX_SCAN_FILES = 10000;
const VIDEO_TYPES = new Set([
  '.mp4', '.m4v', '.webm', '.ogv', '.mov', '.mkv', '.avi', '.mpeg', '.mpg', '.3gp'
]);
const MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.3gp': 'video/3gpp'
};

fs.mkdirSync(VIDEO_ROOT, { recursive: true });

function sendJson(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function safeFilePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath || relativePath.includes('\0')) {
    return null;
  }
  const candidate = path.resolve(VIDEO_ROOT, relativePath);
  const rel = path.relative(VIDEO_ROOT, candidate);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
  return candidate;
}

function walkVideos(dir, relativeDir, results, state) {
  if (state.count >= MAX_SCAN_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (state.count >= MAX_SCAN_FILES) break;
    if (entry.name.startsWith('.')) continue;

    const absolute = path.join(dir, entry.name);
    const relative = path.join(relativeDir, entry.name);
    let stat;
    try {
      stat = fs.statSync(absolute);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      walkVideos(absolute, relative, results, state);
    } else if (stat.isFile() && VIDEO_TYPES.has(path.extname(entry.name).toLowerCase())) {
      results.push({
        name: entry.name,
        path: relative.split(path.sep).join('/'),
        size: stat.size,
        modified: stat.mtime.toISOString(),
        type: MIME_TYPES[path.extname(entry.name).toLowerCase()] || 'application/octet-stream'
      });
      state.count++;
    }
  }
}

function handleStream(req, res, url) {
  const relativePath = url.searchParams.get('file');
  const filePath = safeFilePath(relativePath);
  if (!filePath) return sendJson(res, 400, { error: 'Invalid file path' });

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return sendJson(res, 404, { error: 'Video not found' });
  }
  if (!stat.isFile() || !VIDEO_TYPES.has(path.extname(filePath).toLowerCase())) {
    return sendJson(res, 404, { error: 'Video not found' });
  }

  const size = stat.size;
  const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;

  res.setHeader('Content-Type', type);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Number(match[2]) : size - 1;
    if (!match[1] && match[2]) {
      const suffixLength = Number(match[2]);
      start = Math.max(0, size - suffixLength);
      end = size - 1;
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` });
      return res.end();
    }
    end = Math.min(end, size - 1);
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', error => {
      console.error('Video stream read error:', filePath, error.message);
      if (!res.headersSent) sendJson(res, 500, { error: 'Could not read video file' });
      else res.destroy(error);
    });
    return stream.pipe(res);
  }

  res.writeHead(200, { 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(filePath);
  stream.on('error', error => {
    console.error('Video stream read error:', filePath, error.message);
    if (!res.headersSent) sendJson(res, 500, { error: 'Could not read video file' });
    else res.destroy(error);
  });
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return sendJson(res, 400, { error: 'Bad request URL' });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  if (url.pathname === '/api/videos') {
    const videos = [];
    const state = { count: 0 };
    walkVideos(VIDEO_ROOT, '', videos, state);
    videos.sort((a, b) => a.path.localeCompare(b.path));
    return sendJson(res, 200, {
      videos,
      count: videos.length,
      truncated: state.count >= MAX_SCAN_FILES,
      rootName: path.basename(VIDEO_ROOT) || VIDEO_ROOT
    });
  }

  if (url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, rootName: path.basename(VIDEO_ROOT) || VIDEO_ROOT });
  }

  if (url.pathname === '/stream') return handleStream(req, res, url);

  if (url.pathname === '/' || url.pathname === '/index.html') {
    const indexPath = path.join(__dirname, 'index.html');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    return fs.createReadStream(indexPath).pipe(res);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Video viewer listening on http://0.0.0.0:${PORT}`);
  console.log(`Video directory: ${VIDEO_ROOT}`);
});
