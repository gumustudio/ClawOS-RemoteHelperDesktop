import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { isPathInsideRoot, resolvePathInsideRoots } from '../src/utils/pathGuard';

async function withTempHome(prefix: string, run: (tempHome: string) => Promise<void>) {
  const originalHome = process.env.HOME;
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  process.env.HOME = tempHome;
  try {
    await run(tempHome);
  } finally {
    process.env.HOME = originalHome;
    await fs.rm(tempHome, { recursive: true, force: true });
  }
}

// 显式写好 ~/.clawos/config.json：serverConfig 模块的 DEFAULT_SERVER_PATHS 在首次加载时
// 按当时的 HOME 冻结，同进程多测试不能依赖模块默认值，必须全部落盘。
async function writeServerPathsConfig(paths: Record<string, unknown>) {
  await fs.mkdir(path.join(process.env.HOME!, '.clawos'), { recursive: true });
  await fs.writeFile(
    path.join(process.env.HOME!, '.clawos', 'config.json'),
    JSON.stringify({ paths }, null, 2),
    'utf8'
  );
}

test('pathGuard blocks same-prefix sibling directories', () => {
  assert.equal(isPathInsideRoot('/home/x/notes', '/home/x/notes-private'), false);
  assert.equal(isPathInsideRoot('/home/x/notes', '/home/x/notes/sub'), true);
  assert.equal(isPathInsideRoot('/home/x/notes', '/home/x/notes'), true);
  assert.equal(resolvePathInsideRoots(['/home/x/notes'], '/etc/passwd'), null);
  assert.equal(resolvePathInsideRoots([], '/etc/passwd'), null);
});

test('notesStore rejects sibling directory with matching prefix', async () => {
  await withTempHome('clawos-notes-traversal-', async (tempHome) => {
    const baseDir = path.join(tempHome, 'notes');
    const siblingDir = `${baseDir}-private`;
    await fs.mkdir(path.join(baseDir), { recursive: true });
    await fs.mkdir(path.join(siblingDir, 'victim'), { recursive: true });
    await fs.writeFile(path.join(siblingDir, 'victim', 'keep.txt'), 'keep', 'utf8');

    const { createFolder, deleteFolder } = await import('../src/utils/notesStore');
    await assert.rejects(
      () => createFolder(baseDir, `../${path.basename(siblingDir)}/escape`),
      /Directory traversal/
    );
    await assert.rejects(
      () => deleteFolder(baseDir, `../${path.basename(siblingDir)}`),
      /Directory traversal/
    );

    const stat = await fs.stat(path.join(siblingDir, 'victim', 'keep.txt'));
    assert.equal(stat.isFile(), true);

    await createFolder(baseDir, 'sub/inner');
    const subStat = await fs.stat(path.join(baseDir, 'sub', 'inner'));
    assert.equal(subStat.isDirectory(), true);
  });
});

test('serverConfig records notes root history and validates notesDir stays inside home', async () => {
  await withTempHome('clawos-config-roots-', async (tempHome) => {
    const { saveServerConfig } = await import(`../src/utils/serverConfig?ts=${Date.now()}`);
    const initialNotesDir = path.join(tempHome, '文档', 'initial-notes');
    const nextNotesDir = path.join(tempHome, '文档', 'notesNew');
    const thirdNotesDir = path.join(tempHome, '文档', 'notesThird');
    await writeServerPathsConfig({ notesDir: initialNotesDir });

    await assert.rejects(() => saveServerConfig({ paths: { notesDir: '/etc/evil' } }), /notesDir/);
    await assert.rejects(() => saveServerConfig({ paths: { notesDir: tempHome } }), /notesDir/);
    await assert.rejects(() => saveServerConfig({ paths: { notesDir: 'relative/path' } }), /notesDir/);

    const first = await saveServerConfig({ paths: { notesDir: nextNotesDir } });
    assert.deepEqual(first.paths.notesRoots, [initialNotesDir]);

    const second = await saveServerConfig({ paths: { notesDir: thirdNotesDir } });
    assert.deepEqual(second.paths.notesRoots, [initialNotesDir, nextNotesDir]);

    const unchanged = await saveServerConfig({ paths: { notesDir: thirdNotesDir } });
    assert.deepEqual(unchanged.paths.notesRoots, [initialNotesDir, nextNotesDir]);
  });
});

test('notes routes only accept configured and historical note roots', async () => {
  await withTempHome('clawos-notes-routes-', async (tempHome) => {
    const defaultNotesDir = path.join(tempHome, '文档', '随手小记');
    const nextNotesDir = path.join(tempHome, '文档', 'notesB');
    await fs.mkdir(defaultNotesDir, { recursive: true });
    await fs.writeFile(
      path.join(defaultNotesDir, '旧笔记-1.md'),
      '---\nid: 1\ntitle: "旧笔记"\nupdatedAt: 2026-10-22T00:00:00.000Z\n---\n\n旧内容',
      'utf8'
    );

    // 直接落盘一份"已切换过目录"的配置：notesDir=notesB，历史含默认目录。
    await writeServerPathsConfig({ notesDir: nextNotesDir, notesRoots: [defaultNotesDir] });

    const { default: apiRoutes } = await import(`../src/routes/index?ts=${Date.now()}`);
    const app = express();
    app.use(express.json());
    app.use('/api/system', apiRoutes);

    const badDir = await request(app).get('/api/system/notes').query({ dir: '/etc' });
    assert.equal(badDir.status, 400);
    assert.equal(badDir.body.success, false);

    const badDelete = await request(app)
      .delete('/api/system/notes/folders')
      .send({ dir: tempHome, path: '任意' });
    assert.equal(badDelete.status, 400);

    const historyRead = await request(app)
      .get('/api/system/notes')
      .query({ dir: defaultNotesDir });
    assert.equal(historyRead.status, 200);
    assert.equal(historyRead.body.success, true);
    assert.equal(historyRead.body.data.length, 1);

    const migrateToUnconfigured = await request(app)
      .post('/api/system/notes/migrate')
      .send({ fromDir: defaultNotesDir, toDir: path.join(tempHome, '文档', 'not-registered') });
    assert.equal(migrateToUnconfigured.status, 400);

    const migrateFromOutside = await request(app)
      .post('/api/system/notes/migrate')
      .send({ fromDir: '/etc', toDir: nextNotesDir });
    assert.equal(migrateFromOutside.status, 400);

    const migrateOk = await request(app)
      .post('/api/system/notes/migrate')
      .send({ fromDir: defaultNotesDir, toDir: nextNotesDir });
    assert.equal(migrateOk.status, 200);
    assert.equal(migrateOk.body.success, true);
    assert.equal(migrateOk.body.data.migrated, 1);
  });
});

test('downloads routes restrict file deletion and reject removed rpc passthrough', async () => {
  await withTempHome('clawos-downloads-routes-', async (tempHome) => {
    const downloadsDir = path.join(tempHome, '下载');
    await writeServerPathsConfig({ downloadsDir, musicDownloadsDir: path.join(tempHome, '音乐') });
    await fs.mkdir(downloadsDir, { recursive: true });
    const insideFile = path.join(downloadsDir, 'deleteme.txt');
    await fs.writeFile(insideFile, 'x', 'utf8');
    const outsideFile = path.join(tempHome, 'outside-secret.txt');
    await fs.writeFile(outsideFile, 'keep', 'utf8');

    const { default: downloadRoutes } = await import(`../src/routes/downloads?ts=${Date.now()}`);
    const app = express();
    app.use(express.json());
    app.use('/api/system/downloads', downloadRoutes);

    const deleteInside = await request(app).post('/api/system/downloads/file').send({ filePath: insideFile });
    assert.equal(deleteInside.status, 200);
    assert.equal(deleteInside.body.success, true);
    await assert.rejects(() => fs.stat(insideFile), /ENOENT/);

    const deleteOutside = await request(app).post('/api/system/downloads/file').send({ filePath: outsideFile });
    assert.equal(deleteOutside.status, 400);
    assert.equal(deleteOutside.body.success, false);
    const survivor = await fs.stat(outsideFile);
    assert.equal(survivor.isFile(), true);

    const rpc = await request(app).post('/api/system/downloads/rpc').send({ method: 'aria2.getVersion' });
    assert.equal(rpc.status, 404);

    const createOutside = await request(app)
      .post('/api/system/downloads/create')
      .send({ url: 'http://example.com/f.zip', dir: '/etc' });
    assert.equal(createOutside.status, 400);

    const createInside = await request(app)
      .post('/api/system/downloads/create')
      .send({ url: 'http://example.com/f.zip', dir: path.join(downloadsDir, 'sub') });
    assert.notEqual(createInside.status, 400);
  });
});

test('music stream_local only serves audio files inside allowed download roots', async () => {
  await withTempHome('clawos-music-stream-', async (tempHome) => {
    const musicDir = path.join(tempHome, '音乐');
    await writeServerPathsConfig({ musicDownloadsDir: musicDir, downloadsDir: path.join(tempHome, '下载') });
    await fs.mkdir(musicDir, { recursive: true });
    await fs.writeFile(path.join(musicDir, 'song.mp3'), 'FAKE-MP3', 'utf8');
    await fs.writeFile(path.join(musicDir, 'secret.txt'), 'AUDIT-SECRET', 'utf8');

    const { default: musicRoutes } = await import(`../src/routes/music?ts=${Date.now()}`);
    const app = express();
    app.use(express.json());
    app.use('/api/system/music', musicRoutes);

    const ok = await request(app)
      .get('/api/system/music/stream_local')
      .query({ dir: musicDir, filename: 'song.mp3' });
    assert.equal(ok.status, 200);
    // audio/mpeg 响应不会填充 supertest 的 .text，需从 buffer 取内容。
    const okContent = ok.text ?? Buffer.from(ok.body as Buffer).toString('utf8');
    assert.equal(okContent, 'FAKE-MP3');

    const nonAudio = await request(app)
      .get('/api/system/music/stream_local')
      .query({ dir: musicDir, filename: 'secret.txt' });
    assert.equal(nonAudio.status, 400);

    const outsideDir = await request(app)
      .get('/api/system/music/stream_local')
      .query({ dir: '/etc', filename: 'passwd' });
    assert.equal(outsideDir.status, 400);

    const siblingPrefix = await request(app)
      .get('/api/system/music/stream_local')
      .query({ dir: `${musicDir}-private`, filename: 'song.mp3' });
    assert.equal(siblingPrefix.status, 400);
  });
});
