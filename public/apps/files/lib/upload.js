/** Uploads with progress (XHR, since fetch reports none) and reading of dropped folders. */
import { clientId } from '/core/api.js';

export const MAX_FILE = 64 * 1024 * 1024;

function send(path, blob, { overwrite, snapshot, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/fs/write?path=${encodeURIComponent(path)}&overwrite=${overwrite ? 1 : 0}&snapshot=${snapshot ? 1 : 0}`);
    xhr.setRequestHeader('X-Understory', '1');
    xhr.setRequestHeader('X-Client-Id', clientId);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(JSON.parse(xhr.responseText));
      let message = xhr.statusText || 'Upload failed.';
      try { message = JSON.parse(xhr.responseText).error || message; } catch {}
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error('The connection was lost.'));
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    signal.addEventListener('abort', () => xhr.abort());
    xhr.send(blob);
  });
}

/** A queue that uploads three files at a time. onChange(jobs) fires on every change. */
export function createUploader(onChange) {
  let jobs = [];
  let running = 0;
  let seq = 0;
  let idle = [];
  const emit = () => onChange(jobs.map((j) => ({ ...j })));

  function pump() {
    while (running < 3) {
      const job = jobs.find((j) => j.status === 'waiting');
      if (!job) break;
      start(job);
    }
    if (!running && !jobs.some((j) => j.status === 'waiting')) {
      for (const done of idle.splice(0)) done();
    }
  }

  async function start(job) {
    running++;
    job.status = 'uploading';
    emit();
    try {
      if (job.file.size > MAX_FILE) throw new Error('Too large (64 MB limit).');
      job.result = await send(job.path, job.file, {
        overwrite: job.overwrite,
        snapshot: job.overwrite,
        signal: job.abort.signal,
        onProgress: (loaded) => { job.loaded = Math.min(loaded, job.size); emit(); },
      });
      job.loaded = job.size;
      job.status = 'done';
    } catch (e) {
      job.status = e.name === 'AbortError' ? 'cancelled' : 'error';
      job.error = e.message;
    }
    running--;
    emit();
    pump();
  }

  return {
    /** list: [{ path, file, overwrite }]. Resolves with these jobs once the queue is idle. */
    add(list) {
      const added = list.map((item) => ({
        ...item, id: ++seq, name: item.path.split('/').pop(), size: item.file.size, loaded: 0,
        status: 'waiting', abort: new AbortController(),
      }));
      // Finished uploads make way for the new batch; failures stay until dismissed.
      jobs = [...jobs.filter((j) => j.status !== 'done' && j.status !== 'cancelled'), ...added];
      emit();
      const finished = new Promise((resolve) => idle.push(() => resolve(added)));
      pump();
      return finished;
    },
    cancel(id) {
      for (const job of jobs) {
        if (id !== undefined && job.id !== id) continue;
        if (job.status === 'waiting') job.status = 'cancelled';
        else if (job.status === 'uploading') job.abort.abort();
      }
      emit();
      pump();
    },
    /** Forgets finished jobs. */
    clear() {
      jobs = jobs.filter((j) => j.status === 'waiting' || j.status === 'uploading');
      emit();
    },
  };
}

/**
 * Files and folders from a drop. Call it synchronously inside the drop handler:
 * the DataTransfer is emptied as soon as the handler returns.
 * Resolves with { files: [{ rel, file }], dirs: [rel] }.
 */
export function readDrop(dataTransfer) {
  const items = [...(dataTransfer.items || [])].filter((i) => i.kind === 'file');
  const grabbed = items.map((i) => ({ entry: i.webkitGetAsEntry?.(), file: i.getAsFile() }));
  if (!grabbed.length) grabbed.push(...[...dataTransfer.files].map((file) => ({ file })));

  const files = [];
  const dirs = [];
  const fileOf = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));
  async function childrenOf(entry) {
    const reader = entry.createReader();
    const all = [];
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) return all;
      all.push(...batch);
    }
  }
  async function walk(entry, prefix) {
    if (entry.isFile) files.push({ rel: prefix + entry.name, file: await fileOf(entry) });
    else if (entry.isDirectory) {
      dirs.push(prefix + entry.name);
      for (const child of await childrenOf(entry)) await walk(child, `${prefix}${entry.name}/`);
    }
  }
  return (async () => {
    for (const { entry, file } of grabbed) {
      if (entry) await walk(entry, '');
      else if (file) files.push({ rel: file.name, file });
    }
    return { files, dirs };
  })();
}
