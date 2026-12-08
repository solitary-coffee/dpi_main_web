// 積層灯の Arduino（UNO R3・ATmega328P・Optiboot）へ、ブラウザ（Web Serial）からプログラムを書き込む。
// Arduino IDE（avrdude の arduino 書き込み方式）と同じ STK500v1 の手順で、USB をつなぎ直さずに書き換える。
//   1. DTR/RTS を切り替えて Arduino をリセット → 起動直後の約 1 秒だけ動く書き込み用プログラム（Optiboot）と同期する
//   2. 機種の識別（シグネチャ 1E 95 0F = ATmega328P）を確かめる（違えば書き込まない）
//   3. 128 バイトずつ書き込み、全部を読み返して一致を確かめる
//   4. 書き込みモードを抜けると、新しいプログラムが起動する
// 失敗しても書き込み用プログラムは消えないので、もう一度書き込むか Arduino IDE で書き直せば戻る。

export const ATMEGA328P_SIGNATURE = [0x1e, 0x95, 0x0f];
export const PAGE_SIZE = 128;
export const MAX_PROGRAM_BYTES = 32256;   // 32KB から Optiboot（512 バイト）を除いた広さ

const STK = {
    OK: 0x10, INSYNC: 0x14, EOP: 0x20,
    GET_SYNC: 0x30, SET_DEVICE: 0x42, SET_DEVICE_EXT: 0x45, ENTER_PROGMODE: 0x50, LEAVE_PROGMODE: 0x51,
    LOAD_ADDRESS: 0x55, PROG_PAGE: 0x64, READ_PAGE: 0x74, READ_SIGN: 0x75,
};
// avrdude が ATmega328P に送る値（Optiboot は中身を読み捨てるが、長さは合わせる必要がある）
const DEVICE_PARAMS = [0x86, 0x00, 0x00, 0x01, 0x01, 0x01, 0x01, 0x03, 0xff, 0xff, 0xff, 0xff, 0x00, 0x80, 0x04, 0x00, 0x00, 0x00, 0x80, 0x00];
const DEVICE_EXT_PARAMS = [0x05, 0x04, 0xd7, 0xc2, 0x00];

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const hex2 = (value) => value.toString(16).toUpperCase().padStart(2, '0');

// Intel HEX を、0 番地からのプログラムの中身にする（チェックサムも確かめる）
export function parseIntelHex(text) {
    const memory = new Uint8Array(MAX_PROGRAM_BYTES).fill(0xff);
    let size = 0;
    let base = 0;
    let ended = false;
    const lines = String(text).split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
    for (const [index, line] of lines.entries()) {
        if (ended) break;
        if (!/^:[0-9A-Fa-f]+$/u.test(line) || line.length < 11 || line.length % 2 === 0) throw new Error(`HEX の ${index + 1} 行目の形式が正しくありません。`);
        const bytes = [];
        for (let i = 1; i < line.length; i += 2) bytes.push(Number.parseInt(line.slice(i, i + 2), 16));
        const [length, high, low, type] = bytes;
        if (bytes.length !== length + 5) throw new Error(`HEX の ${index + 1} 行目の長さが合いません。`);
        if ((bytes.reduce((sum, value) => sum + value, 0) & 0xff) !== 0) throw new Error(`HEX の ${index + 1} 行目のチェックサムが合いません。`);
        const data = bytes.slice(4, 4 + length);
        if (type === 0x00) {
            const address = base + (high << 8) + low;
            if (address + length > MAX_PROGRAM_BYTES) throw new Error('プログラムが大きすぎます（書き込み用プログラムの領域にかかります）。');
            memory.set(data, address);
            size = Math.max(size, address + length);
        } else if (type === 0x01) {
            ended = true;
        } else if (type === 0x02) {
            base = ((data[0] << 8) | data[1]) << 4;
        } else if (type === 0x04) {
            base = ((data[0] << 8) | data[1]) << 16;
        } else if (type !== 0x03 && type !== 0x05) {
            throw new Error(`HEX の ${index + 1} 行目に未対応の種類（${type}）があります。`);
        }
    }
    if (!ended) throw new Error('HEX の終わり（EOF）がありません。途中で切れています。');
    if (size === 0) throw new Error('HEX に中身がありません。');
    return memory.slice(0, size);
}

// Web Serial のポートを、決まった数のバイトを時間切れ付きで読める形にする
export async function openRawPort(port, baudRate) {
    await port.open({ baudRate });
    const reader = port.readable.getReader();
    const writer = port.writable.getWriter();
    const buffer = [];
    let wake = null;
    let closed = false;
    const pump = (async () => {
        try {
            for (;;) {
                const { value, done } = await reader.read();
                if (done) break;
                for (const byte of value) buffer.push(byte);
                wake?.();
            }
        } catch { /* 閉じたとき */ }
        closed = true;
        wake?.();
    })();
    return {
        async read(count, timeoutMs) {
            const end = Date.now() + timeoutMs;
            while (buffer.length < count) {
                if (closed) throw new Error('ポートが閉じられました。');
                const left = end - Date.now();
                if (left <= 0) throw new Error('Arduino から返事がありません。');
                await new Promise((resolve) => { wake = resolve; setTimeout(resolve, left); });
                wake = null;
            }
            return Uint8Array.from(buffer.splice(0, count));
        },
        drain() { buffer.length = 0; },
        write(bytes) { return writer.write(Uint8Array.from(bytes)); },
        async reset() {
            // avrdude と同じ: DTR/RTS を下げて 250ms、上げて 50ms（UNO の自動リセット回路が働く）
            await port.setSignals({ dataTerminalReady: false, requestToSend: false });
            await sleep(250);
            await port.setSignals({ dataTerminalReady: true, requestToSend: true });
            await sleep(50);
        },
        async close() {
            try { await reader.cancel(); } catch { /* 無視 */ }
            try { reader.releaseLock(); } catch { /* 無視 */ }
            try { writer.releaseLock(); } catch { /* 無視 */ }
            await pump;
            try { await port.close(); } catch { /* 無視 */ }
        },
    };
}

async function stkCommand(io, bytes, replyLength = 0, timeoutMs = 1000) {
    await io.write([...bytes, STK.EOP]);
    const reply = await io.read(replyLength + 2, timeoutMs);
    if (reply[0] !== STK.INSYNC || reply[reply.length - 1] !== STK.OK) {
        throw new Error(`Arduino の返事が想定と違います（${[...reply].map(hex2).join(' ')}）。`);
    }
    return reply.slice(1, 1 + replyLength);
}

async function sync(io) {
    for (let attempt = 0; attempt < 10; attempt += 1) {
        if (attempt === 5) await io.reset();   // 途中で一度リセットし直す
        io.drain();
        try {
            await io.write([STK.GET_SYNC, STK.EOP]);
            const reply = await io.read(2, 200);
            if (reply[0] === STK.INSYNC && reply[1] === STK.OK) {
                io.drain();
                return true;
            }
        } catch { /* もう一度 */ }
    }
    return false;
}

// program（parseIntelHex の結果）を書き込んで読み返す。onProgress({ phase, done, total })
export async function flashProgram(io, program, { onProgress = () => {} } = {}) {
    if (!(program instanceof Uint8Array) || program.length === 0 || program.length > MAX_PROGRAM_BYTES) throw new Error('書き込むプログラムが正しくありません。');
    onProgress({ phase: 'sync', done: 0, total: 1 });
    await io.reset();
    if (!await sync(io)) throw new Error('Arduino の書き込みモードに入れませんでした（同期できません）。');
    const signature = await stkCommand(io, [STK.READ_SIGN], 3);
    if (ATMEGA328P_SIGNATURE.some((value, index) => signature[index] !== value)) {
        throw new Error(`Arduino UNO（ATmega328P）ではありません（識別 ${[...signature].map(hex2).join(' ')}）。書き込みをやめました。`);
    }
    await stkCommand(io, [STK.SET_DEVICE, ...DEVICE_PARAMS]);
    await stkCommand(io, [STK.SET_DEVICE_EXT, ...DEVICE_EXT_PARAMS]);
    await stkCommand(io, [STK.ENTER_PROGMODE]);
    const pages = Math.ceil(program.length / PAGE_SIZE);
    const pageAt = (index) => {
        const page = new Uint8Array(PAGE_SIZE).fill(0xff);
        page.set(program.subarray(index * PAGE_SIZE, (index + 1) * PAGE_SIZE));
        return page;
    };
    const loadAddress = (index) => {
        const word = (index * PAGE_SIZE) >> 1;   // 番地は 2 バイト単位
        return stkCommand(io, [STK.LOAD_ADDRESS, word & 0xff, (word >> 8) & 0xff]);
    };
    for (let index = 0; index < pages; index += 1) {
        await loadAddress(index);
        await stkCommand(io, [STK.PROG_PAGE, 0x00, PAGE_SIZE, 0x46, ...pageAt(index)], 0, 2000);
        onProgress({ phase: 'write', done: index + 1, total: pages });
    }
    for (let index = 0; index < pages; index += 1) {
        await loadAddress(index);
        const read = await stkCommand(io, [STK.READ_PAGE, 0x00, PAGE_SIZE, 0x46], PAGE_SIZE, 2000);
        const expected = pageAt(index);
        const at = expected.findIndex((value, offset) => read[offset] !== value);
        if (at >= 0) throw new Error(`読み返した中身が一致しません（${index * PAGE_SIZE + at} 番地）。もう一度書き込んでください。`);
        onProgress({ phase: 'verify', done: index + 1, total: pages });
    }
    await stkCommand(io, [STK.LEAVE_PROGMODE]);   // ここで新しいプログラムが起動する
    return { bytes: program.length, pages };
}

// ポートを開いて書き込み、閉じる（UNO R3 の Optiboot は 115200bps。古い書き込み用プログラムの 57600bps も試す）
export async function flashArduino(port, hexText, { onProgress, open = openRawPort } = {}) {
    const program = parseIntelHex(hexText);
    let lastError = null;
    for (const baudRate of [115200, 57600]) {
        const io = await open(port, baudRate);
        try {
            return { ...await flashProgram(io, program, { onProgress }), baudRate };
        } catch (error) {
            lastError = error;
            if (!/同期できません/u.test(error.message)) throw error;   // 同期できたのに失敗したなら、速さを変えても同じ
        } finally {
            await io.close();
        }
    }
    throw lastError;
}
