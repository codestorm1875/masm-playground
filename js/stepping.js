import { HOOK_BASE } from './linker.js';

function justCalled(cpu) {
  const op = cpu.mem[cpu.start];
  if (op !== 0xe8 && !(op === 0xff && (cpu.mem[cpu.start + 1] >> 3 & 7) === 2)) return null;
  const esp = cpu.r[4] >>> 0, back = cpu.view.getUint32(esp, true);
  return back > cpu.start && back <= cpu.start + 7 && cpu.eip !== back ? { back, esp } : null;
}

export function stepper(machine, kind) {
  const { cpu } = machine, starts = new Set(machine.program.lines.map(l => l.address));
  let inside = null;
  return stops => {
    if (kind === 'instruction') return cpu.eip < HOOK_BASE;
    if (kind === 'into') return starts.has(cpu.eip);
    if (stops.has(cpu.eip)) return true;
    if (inside) {
      if (cpu.eip !== inside.back || cpu.r[4] >>> 0 <= inside.esp) return false;
      inside = null;
      return kind === 'over' && starts.has(cpu.eip);
    }
    inside = justCalled(cpu);
    if (inside) return false;
    if (kind === 'over') return starts.has(cpu.eip);
    return [0xc2, 0xc3].includes(cpu.mem[cpu.start]) && cpu.eip < HOOK_BASE;
  };
}
