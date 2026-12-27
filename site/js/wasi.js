const EBADF = 8, ENOENT = 44, EINVAL = 28;

class Exit extends Error {
  constructor(code) { super('exit'); this.code = code; }
}

export const fileKey = name => name.replace(/\\/g, '/').split('/').pop().toLowerCase();

export function runTool(module, args, files) {
  const outputs = new Map();
  const text = [];
  const fds = new Map([[0, { data: new Uint8Array(0), pos: 0 }], [1, { std: true }], [2, { std: true }], [3, { dir: true }]]);
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  let nextFd = 4, memory;
  const view = () => new DataView(memory.buffer);
  const bytes = () => new Uint8Array(memory.buffer);
  const argv = args.map(a => encoder.encode(a + '\0'));
  const find = name => outputs.get(fileKey(name)) ?? files.get(fileKey(name));

  const stat = (ptr, type, size) => {
    bytes().fill(0, ptr, ptr + 64);
    view().setUint8(ptr + 16, type);
    view().setBigUint64(ptr + 32, BigInt(size), true);
  };

  const api = {
    args_sizes_get(count, size) {
      view().setUint32(count, argv.length, true);
      view().setUint32(size, argv.reduce((n, a) => n + a.length, 0), true);
      return 0;
    },
    args_get(list, buffer) {
      for (const a of argv) {
        view().setUint32(list, buffer, true);
        bytes().set(a, buffer);
        list += 4;
        buffer += a.length;
      }
      return 0;
    },
    environ_sizes_get(count, size) { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0; },
    environ_get: () => 0,
    clock_time_get(id, precision, ptr) { view().setBigUint64(ptr, BigInt(Date.now()) * 1000000n, true); return 0; },
    fd_fdstat_get(fd, ptr) {
      const f = fds.get(fd);
      if (!f) return EBADF;
      bytes().fill(0, ptr, ptr + 24);
      view().setUint8(ptr, f.dir ? 3 : f.std ? 2 : 4);
      view().setBigUint64(ptr + 8, 0x1fffffffn, true);
      view().setBigUint64(ptr + 16, 0x1fffffffn, true);
      return 0;
    },
    fd_fdstat_set_flags: () => 0,
    fd_filestat_set_size: () => 0,
    fd_prestat_get(fd, ptr) {
      if (fd !== 3) return EBADF;
      view().setUint32(ptr, 0, true);
      view().setUint32(ptr + 4, 1, true);
      return 0;
    },
    fd_prestat_dir_name(fd, ptr) { bytes()[ptr] = 47; return 0; },
    fd_read(fd, iovs, count, result) {
      const f = fds.get(fd);
      if (!f?.data) return EBADF;
      let total = 0;
      for (let i = 0; i < count; i++) {
        const ptr = view().getUint32(iovs + i * 8, true), len = view().getUint32(iovs + i * 8 + 4, true);
        const part = f.data.subarray(f.pos, Math.min(f.pos + len, f.data.length));
        bytes().set(part, ptr);
        f.pos += part.length;
        total += part.length;
      }
      view().setUint32(result, total, true);
      return 0;
    },
    fd_write(fd, iovs, count, result) {
      const f = fds.get(fd);
      if (!f) return EBADF;
      let total = 0;
      for (let i = 0; i < count; i++) {
        const ptr = view().getUint32(iovs + i * 8, true), len = view().getUint32(iovs + i * 8 + 4, true);
        const part = bytes().slice(ptr, ptr + len);
        total += len;
        if (f.std) { text.push(decoder.decode(part)); continue; }
        if (f.pos + len > f.data.length) {
          const grown = new Uint8Array(f.pos + len);
          grown.set(f.data);
          f.data = grown;
          f.save(grown);
        }
        f.data.set(part, f.pos);
        f.pos += len;
      }
      view().setUint32(result, total, true);
      return 0;
    },
    fd_seek(fd, offset, whence, result) {
      const f = fds.get(fd);
      if (!f?.data) return EBADF;
      const base = whence === 0 ? 0 : whence === 1 ? f.pos : f.data.length;
      if (base + Number(offset) < 0) return EINVAL;
      f.pos = base + Number(offset);
      view().setBigUint64(result, BigInt(f.pos), true);
      return 0;
    },
    fd_close(fd) { return fds.delete(fd) ? 0 : EBADF; },
    path_filestat_get(fd, flags, path, length, ptr) {
      const data = find(decoder.decode(bytes().slice(path, path + length)));
      if (!data) return ENOENT;
      stat(ptr, 4, data.length);
      return 0;
    },
    path_open(dirfd, dirflags, path, length, oflags, rights, inheriting, fdflags, result) {
      const name = decoder.decode(bytes().slice(path, path + length));
      const f = { pos: 0, save: data => outputs.set(fileKey(name), data) };
      if (oflags & 1) {
        f.data = new Uint8Array(0);
        f.save(f.data);
      } else {
        f.data = find(name);
        if (!f.data) return ENOENT;
      }
      fds.set(nextFd, f);
      view().setUint32(result, nextFd++, true);
      return 0;
    },
    path_remove_directory: () => ENOENT,
    path_unlink_file: () => 0,
    proc_exit(code) { throw new Exit(code); },
  };

  const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: api });
  memory = instance.exports.memory;
  let code = 0;
  try {
    instance.exports._start();
  } catch (e) {
    if (!(e instanceof Exit)) throw e;
    code = e.code;
  }
  return { code, text: text.join(''), outputs };
}
