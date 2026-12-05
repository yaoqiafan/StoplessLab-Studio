import React, { useMemo, useState } from 'react';
import { Copy, RotateCcw } from 'lucide-react';
import { useLocale } from '../../i18n/LocaleContext';
import type { ToolPanelProps } from '../types';

type ByteOrder = 'ABCD' | 'DCBA' | 'CDAB' | 'BADC';

function parseHexBytes(raw: string): { bytes: number[]; error?: string } {
  const cleaned = raw.replace(/0x/gi, ' ').replace(/[,;\r\n\t]+/g, ' ').trim();
  if (!cleaned) return { bytes: [] };

  const tokens = cleaned.includes(' ')
    ? cleaned.split(/\s+/)
    : cleaned.match(/.{1,2}/g) ?? [];

  const bytes: number[] = [];
  for (const tok of tokens) {
    if (!/^[0-9a-fA-F]{1,2}$/.test(tok)) {
      return { bytes: [], error: `Invalid hex byte: "${tok}"` };
    }
    bytes.push(parseInt(tok, 16));
  }
  return { bytes };
}

function toHexByte(n: number): string {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, '0');
}

/** 标准 Modbus RTU CRC-16 (poly 0xA001, init 0xFFFF, 返回 [Lo, Hi]) */
function calcModbusCrc16(bytes: number[]): { crc: number; lo: number; hi: number } {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b & 0xff;
    for (let i = 0; i < 8; i++) {
      if ((crc & 0x0001) !== 0) {
        crc = (crc >> 1) ^ 0xa001;
      } else {
        crc >>= 1;
      }
    }
  }
  return { crc, lo: crc & 0xff, hi: (crc >> 8) & 0xff };
}

function reorder4(b: number[], order: ByteOrder): Uint8Array {
  const [a, x, c, d] = b;
  if (order === 'ABCD') return new Uint8Array([a, x, c, d]);
  if (order === 'DCBA') return new Uint8Array([d, c, x, a]);
  if (order === 'CDAB') return new Uint8Array([c, d, a, x]);
  return new Uint8Array([x, a, d, c]);
}

const ModbusByteTool: React.FC<ToolPanelProps> = ({ onNotify }) => {
  const { pick } = useLocale();
  const [hexInput, setHexInput] = useState('01 03 00 00 00 02');
  const [regHex, setRegHex] = useState('42 C8 00 00');
  const [order, setOrder] = useState<ByteOrder>('ABCD');
  const [decInput, setDecInput] = useState('255');

  const copyText = (val: string, label: string) => {
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(val);
    onNotify(`${pick('已复制', 'Copied')} ${label}: ${val}`);
  };

  const frameResult = useMemo(() => {
    const parsed = parseHexBytes(hexInput);
    if (parsed.error || parsed.bytes.length === 0) {
      return { error: parsed.error, bytes: [] as number[], crcHex: '', fullFrame: '' };
    }
    const { lo, hi } = calcModbusCrc16(parsed.bytes);
    const crcHex = `${toHexByte(lo)} ${toHexByte(hi)}`;
    const fullFrame = [...parsed.bytes.map(toHexByte), toHexByte(lo), toHexByte(hi)].join(' ');
    return { bytes: parsed.bytes, crcHex, crcWord: `0x${toHexByte(hi)}${toHexByte(lo)}`, fullFrame };
  }, [hexInput]);

  const decoded = useMemo(() => {
    const parsed = parseHexBytes(regHex);
    if (parsed.error || parsed.bytes.length < 2) {
      return { error: parsed.error };
    }
    const b = parsed.bytes;
    const u16BE = (b[0] << 8) | b[1];
    const i16BE = u16BE > 0x7fff ? u16BE - 0x10000 : u16BE;
    const u16LE = (b[1] << 8) | b[0];
    const i16LE = u16LE > 0x7fff ? u16LE - 0x10000 : u16LE;

    let float32: string | null = null;
    let int32: number | null = null;
    let uint32: number | null = null;
    if (b.length >= 4) {
      const ordered = reorder4(b.slice(0, 4), order);
      const view = new DataView(ordered.buffer);
      float32 = Number(view.getFloat32(0, false).toPrecision(7)).toString();
      int32 = view.getInt32(0, false);
      uint32 = view.getUint32(0, false);
    }
    const ascii = b.map((v) => (v >= 32 && v <= 126 ? String.fromCharCode(v) : '.')).join('');
    return { u16BE, i16BE, u16LE, i16LE, float32, int32, uint32, ascii };
  }, [regHex, order]);

  const radixResult = useMemo(() => {
    const t = decInput.trim();
    if (!t) return null;
    const num = /^0x/i.test(t)
      ? parseInt(t, 16)
      : /^0b/i.test(t)
        ? parseInt(t.slice(2), 2)
        : Number(t);
    if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
    const u32 = num >>> 0;
    return {
      dec: num.toString(10),
      hex: `0x${u32.toString(16).toUpperCase()}`,
      bin: u32.toString(2).replace(/\B(?=(\d{4})+(?!\d))/g, ' '),
    };
  }, [decInput]);

  return (
    <div className="space-y-5">
      {/* 1. Modbus RTU CRC-16 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-white">
              {pick('Modbus RTU CRC-16 校验与拼帧', 'Modbus RTU CRC-16 Framing')}
            </h4>
            <p className="text-xs text-slate-400">
              {pick('输入十六进制报文（空格可省略），自动按低字节在前追加 CRC-16', 'Enter hex bytes to compute low-byte-first Modbus CRC-16')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setHexInput('01 03 00 00 00 02')}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>{pick('示例帧', 'Sample')}</span>
          </button>
        </div>

        <input
          value={hexInput}
          onChange={(e) => setHexInput(e.target.value)}
          placeholder="01 03 00 00 00 02"
          className="font-mono-tabular w-full rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-sky-100 outline-none focus:border-sky-400/60"
        />

        {frameResult.error ? (
          <p className="text-xs text-rose-400">{frameResult.error}</p>
        ) : frameResult.fullFrame ? (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <button
              type="button"
              onClick={() => copyText(frameResult.crcHex, 'CRC16')}
              className="sm:col-span-4 flex items-center justify-between rounded-xl border border-sky-400/30 bg-sky-500/10 px-3.5 py-2.5 text-left hover:bg-sky-500/18 cursor-pointer"
            >
              <div>
                <div className="text-[10px] uppercase tracking-wider text-sky-300">CRC-16 (Lo Hi)</div>
                <div className="font-mono-tabular text-sm font-bold text-white mt-0.5">
                  {frameResult.crcHex}
                </div>
              </div>
              <Copy className="h-3.5 w-3.5 text-sky-300" />
            </button>

            <button
              type="button"
              onClick={() => copyText(frameResult.fullFrame, 'RTU Frame')}
              className="sm:col-span-8 flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-left hover:border-indigo-300/50 cursor-pointer"
            >
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {pick('完整 Modbus RTU 发送帧', 'Complete RTU Frame')} ({frameResult.bytes.length + 2} B)
                </div>
                <div className="font-mono-tabular break-all text-xs sm:text-sm font-semibold text-emerald-200 mt-0.5">
                  {frameResult.fullFrame}
                </div>
              </div>
              <Copy className="h-3.5 w-3.5 shrink-0 text-slate-300" />
            </button>
          </div>
        ) : null}
      </div>

      {/* 2. IEEE-754 Float32 & 多字节序解析 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-white">
            {pick('寄存器字节序解析（Float32 / Int32 / Int16 / ASCII）', 'Register Byte-Order Decoder')}
          </h4>
          <div className="grid grid-cols-4 w-full sm:w-auto sm:flex items-center gap-1 rounded-xl border border-white/10 bg-black/40 p-1">
            {(['ABCD', 'CDAB', 'DCBA', 'BADC'] as ByteOrder[]).map((o) => (
              <button
                key={o}
                type="button"
                onClick={() => setOrder(o)}
                className={`font-mono-tabular rounded-lg px-2 py-1.5 sm:py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
                  order === o ? 'bg-indigo-400 text-[#05060B]' : 'text-slate-400 hover:text-white'
                }`}
              >
                {o}
              </button>
            ))}
          </div>
        </div>

        <input
          value={regHex}
          onChange={(e) => setRegHex(e.target.value)}
          placeholder="42 C8 00 00 (4 bytes = 100.0)"
          className="font-mono-tabular w-full rounded-xl border border-white/12 bg-black/50 px-3.5 py-2.5 text-sm text-indigo-100 outline-none focus:border-indigo-400/60"
        />

        {decoded.error ? (
          <p className="text-xs text-rose-400">{decoded.error}</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl border border-white/8 bg-black/40 p-3">
              <div className="text-[10px] text-slate-400">Float32 ({order})</div>
              <div className="font-mono-tabular mt-1 text-sm font-bold text-sky-200">
                {decoded.float32 ?? '—'}
              </div>
            </div>
            <div className="rounded-xl border border-white/8 bg-black/40 p-3">
              <div className="text-[10px] text-slate-400">Int32 ({order})</div>
              <div className="font-mono-tabular mt-1 text-sm font-bold text-white">
                {decoded.int32 ?? '—'}
              </div>
            </div>
            <div className="rounded-xl border border-white/8 bg-black/40 p-3">
              <div className="text-[10px] text-slate-400">Int16 BE / LE</div>
              <div className="font-mono-tabular mt-1 text-sm font-bold text-white">
                {decoded.i16BE ?? '—'} / {decoded.i16LE ?? '—'}
              </div>
            </div>
            <div className="rounded-xl border border-white/8 bg-black/40 p-3">
              <div className="text-[10px] text-slate-400">ASCII</div>
              <div className="font-mono-tabular mt-1 text-sm font-bold text-violet-200">
                {decoded.ascii || '—'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. 快速进制互转 */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5 space-y-3">
        <h4 className="text-sm font-bold text-white">
          {pick('快捷进制互转（支持十进制 / 0x十六进制 / 0b二进制）', 'Quick Radix Converter (DEC / 0xHEX / 0bBIN)')}
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
          <input
            value={decInput}
            onChange={(e) => setDecInput(e.target.value)}
            placeholder="255 / 0xFF / 0b11111111"
            className="sm:col-span-4 font-mono-tabular rounded-xl border border-white/12 bg-black/50 px-3.5 py-2 text-sm text-white outline-none focus:border-indigo-400/60"
          />
          {radixResult && (
            <div className="sm:col-span-8 grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                { label: 'DEC', val: radixResult.dec, span: '' },
                { label: 'HEX', val: radixResult.hex, span: '' },
                { label: 'BIN', val: radixResult.bin, span: 'col-span-2 sm:col-span-1' },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => copyText(item.val, item.label)}
                  className={`rounded-xl border border-white/10 bg-black/40 px-2.5 py-2 text-left hover:border-sky-400/40 cursor-pointer ${item.span}`}
                >
                  <div className="text-[10px] text-slate-500">{item.label}</div>
                  <div className="font-mono-tabular break-all text-xs font-semibold text-slate-100">
                    {item.val}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ModbusByteTool;
