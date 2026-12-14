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


function probeVideo(filePath) {
  return new Promise((resolve, reject) => {
    const probe = require('node:child_process').spawn('ffprobe', [
      '-v', 'error', '-show_entries',
      'stream=codec_type,codec_name', '-of', 'json', filePath
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    probe.stdout.setEncoding('utf8');
    probe.stderr.setEncoding('utf8');
    probe.stdout.on('data', chunk => { stdout += chunk; });
    probe.stderr.on('data', chunk => { stderr += chunk; });
    probe.on('error', reject);
    probe.on('close', code => {
      if (code !== 0) return reject(new Error(stderr.trim() || 'ffprobe failed'));
      try { resolve(JSON.parse(stdout)); }
      catch (error) { reject(error); }
    });
  });
}

async function handlePlayback(req, res, url) {
  let relativePath = url.searchParams.get('file');
  if (!relativePath && url.pathname.startsWith('/play/')) {
    const token = url.pathname.slice('/play/'.length).split('/')[0];
    try { relativePath = Buffer.from(token, 'base64url').toString('utf8'); }
    catch { relativePath = null; }
  }
  console.log('[PLAY] requested file:', relativePath || '(missing)');
  const filePath = safeFilePath(relativePath);
  if (!filePath) return sendJson(res, 400, { error: 'Invalid file path' });

  let stat;
  try { stat = fs.statSync(filePath); }
  catch { return sendJson(res, 404, { error: 'Video not found' }); }
  if (!stat.isFile() || !VIDEO_TYPES.has(path.extname(filePath).toLowerCase())) {
    return sendJson(res, 404, { error: 'Video not found' });
  }

  let info;
  try {
    info = await probeVideo(filePath);
  } catch (error) {
    console.error('ffprobe error:', error.message);
    return sendJson(res, 503, {
      error: 'FFmpeg/ffprobe is not available. Start the app with ./run.sh to install it.',
      details: error.message
    });
  }

  const streams = Array.isArray(info.streams) ? info.streams : [];
  const video = streams.find(stream => stream.codec_type === 'video');
  const audio = streams.find(stream => stream.codec_type === 'audio');
  if (!video) return sendJson(res, 415, { error: 'No video stream found' });

  const ext = path.extname(filePath).toLowerCase();
  const browserFriendly = ['.mp4', '.m4v'].includes(ext) &&
    video.codec_name === 'h264' &&
    (!audio || audio.codec_name === 'aac');

  if (browserFriendly) {
    console.log('Direct playback (H.264/AAC):', relativePath);
    return handleStream(req, res, url);
  }

  console.log('Transcoding for browser compatibility:', relativePath,
    'video=' + video.codec_name, 'audio=' + (audio ? audio.codec_name : 'none'));

  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.end();
  }

  const { spawn } = require('node:child_process');
  const ffmpeg = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', filePath,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    '-flush_packets', '1',
    '-f', 'mp4', 'pipe:1'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  console.log('[FFMPEG] started; pid=', ffmpeg.pid, 'file=', relativePath);
  let ffmpegBytes = 0;
  let ffmpegFirstChunkLogged = false;
  ffmpeg.stdout.on('data', chunk => {
    ffmpegBytes += chunk.length;
    if (!ffmpegFirstChunkLogged) {
      ffmpegFirstChunkLogged = true;
      console.log('[FFMPEG] first output chunk:', chunk.length, 'bytes');
    }
  });

  let ffmpegError = '';
  ffmpeg.stderr.setEncoding('utf8');
  ffmpeg.stderr.on('data', chunk => {
    ffmpegError += chunk;
    if (ffmpegError.length > 12000) ffmpegError = ffmpegError.slice(-12000);
  });
  ffmpeg.on('error', error => {
    console.error('FFmpeg spawn error:', error.message);
    if (!res.headersSent) sendJson(res, 503, { error: 'Could not start FFmpeg', details: error.message });
    else res.destroy(error);
  });
  ffmpeg.on('close', code => {
    console.log('[FFMPEG] closed; code=', code, 'bytes=', ffmpegBytes,
      'stderr=', ffmpegError.trim() || '(empty)');
    if (code !== 0 && code !== null) {
      console.error('FFmpeg exited with code', code, ffmpegError);
      if (!res.headersSent) sendJson(res, 500, { error: 'Video conversion failed', details: ffmpegError });
      else if (!res.destroyed) res.destroy(new Error('FFmpeg conversion failed'));
    }
  });

  // The request itself may emit "close" as soon as its GET body is complete.
  // Watch the response instead, and stop FFmpeg only if the client disconnects.
  res.on('close', () => {
    console.log('[PLAY] response closed; writableEnded=', res.writableEnded,
      'ffmpegBytes=', ffmpegBytes, 'ffmpegExitCode=', ffmpeg.exitCode);
    if (!res.writableEnded && ffmpeg.exitCode === null && !ffmpeg.killed) {
      console.log('[FFMPEG] stopping because client disconnected');
      ffmpeg.kill('SIGTERM');
    }
  });
  ffmpeg.stdout.on('error', error => {
    console.error('FFmpeg output stream error:', error.message);
    if (!res.destroyed) res.destroy(error);
  });
  res.writeHead(200, {
    'Content-Type': 'video/mp4',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  ffmpeg.stdout.pipe(res);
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

  console.log('[HTTP]', req.method, req.url);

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
  if (url.pathname === '/play' || url.pathname.startsWith('/play/')) return handlePlayback(req, res, url);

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
