import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { MAX_PROGRAM_BYTES, PAGE_SIZE, flashArduino, parseIntelHex } from '../site/patlite-admin/flash.js';

const HEX_PATH = new URL('../site/patlite-admin/firmware/PatliteController-2.4.hex', import.meta.url);

// Arduino UNO の書き込み用プログラム（Optiboot）の受け答えを真似る（STK500v1 の必要な分だけ）
class FakeOptiboot {
    constructor({ signature = [0x1e, 0x95, 0x0f], syncAtBaud = 115200, corruptAt = -1 } = {}) {
        this.memory = new Uint8Array(MAX_PROGRAM_BYTES).fill(0xff);
        this.signature = signature;
        this.syncAtBaud = syncAtBaud;
        this.corruptAt = corruptAt;
        this.address = 0;
        this.out = [];
        this.resets = 0;
        this.left = false;
        this.pagesWritten = 0;
        this.opened = [];
        this.closed = 0;
    }

    open(_port, baudRate) {
        this.opened.push(baudRate);
        const board = this;
        const ok = () => [0x14, 0x10];
        return {
            async read(count) {
                if (board.out.length < count) throw new Error('Arduino から返事がありません。');
                return Uint8Array.from(board.out.splice(0, count));
            },
            drain() { board.out.length = 0; },
            async reset() { board.resets += 1; },
            async close() { board.closed += 1; },
            async write(bytes) {
                if (baudRate !== board.syncAtBaud) return;   // 速さが違うと返事が来ない
                const [cmd] = bytes;
                assert.equal(bytes[bytes.length - 1], 0x20, '命令の終わりは CRC_EOP');
                if (cmd === 0x30 || cmd === 0x50) board.out.push(...ok());
                else if (cmd === 0x75) board.out.push(0x14, ...board.signature, 0x10);
                else if (cmd === 0x42) { assert.equal(bytes.length, 22); board.out.push(...ok()); }
                else if (cmd === 0x45) { assert.equal(bytes.length, 7); board.out.push(...ok()); }
                else if (cmd === 0x51) { board.left = true; board.out.push(...ok()); }
                else if (cmd === 0x55) { board.address = (bytes[1] | (bytes[2] << 8)) * 2; board.out.push(...ok()); }
                else if (cmd === 0x64) {
                    const length = (bytes[1] << 8) | bytes[2];
                    assert.equal(bytes[3], 0x46);
                    assert.equal(length, PAGE_SIZE);
                    assert.equal(board.address % PAGE_SIZE, 0, 'ページの頭から書く');
                    board.memory.set(bytes.slice(4, 4 + length), board.address);
                    if (board.address === board.corruptAt) board.memory[board.address] ^= 0xff;
                    board.pagesWritten += 1;
                    board.out.push(...ok());
                } else if (cmd === 0x74) {
                    const length = (bytes[1] << 8) | bytes[2];
                    board.out.push(0x14, ...board.memory.slice(board.address, board.address + length), 0x10);
                } else throw new Error(`未対応の命令 ${cmd}`);
            },
        };
    }
}

test('Intel HEX を読み、チェックサムと終わりを確かめる', () => {
    const program = parseIntelHex(':0400000001020304F2\n:00000001FF\n');
    assert.deepEqual([...program], [1, 2, 3, 4]);
    assert.throws(() => parseIntelHex(':0400000001020304F3\n:00000001FF\n'), /チェックサム/u);
    assert.throws(() => parseIntelHex(':0400000001020304F2\n'), /EOF/u);
    assert.throws(() => parseIntelHex(':02800000AAAA2A\n:00000001FF\n'), /大きすぎ/u);   // 0x8000 番地は書き込み用プログラムの領域より先
});

test('サイトに置いた Ver.2.4 の HEX は、ページの照合値と一致し、UNO に入る大きさ', async () => {
    const text = (await readFile(HEX_PATH, 'utf8')).replace(/\r\n/gu, '\n');
    const script = await readFile(new URL('../site/patlite-admin/script.js', import.meta.url), 'utf8');
    const expected = script.match(/sha256: '([0-9a-f]{64})'/u)?.[1];
    assert.equal(createHash('sha256').update(text).digest('hex'), expected);
    const program = parseIntelHex(text);
    assert.ok(program.length > 8000 && program.length <= MAX_PROGRAM_BYTES);
    assert.ok(Buffer.from(program).includes(Buffer.from('OK PONG PATLITE_V2 VER=2.4')), 'PING の応答に版が入っている');
});

test('書き込み → 読み返し → 書き込みモードを抜ける、まで通る', async () => {
    const text = await readFile(HEX_PATH, 'utf8');
    const program = parseIntelHex(text);
    const board = new FakeOptiboot();
    const progress = [];
    const result = await flashArduino({}, text, { open: (port, baud) => board.open(port, baud), onProgress: (item) => progress.push(item.phase) });
    assert.equal(result.baudRate, 115200);
    assert.equal(result.pages, Math.ceil(program.length / PAGE_SIZE));
    assert.deepEqual([...board.memory.slice(0, program.length)], [...program]);
    assert.ok(board.left, '最後に書き込みモードを抜ける（新しいプログラムが起動する）');
    assert.equal(board.closed, 1);
    assert.ok(progress.includes('write') && progress.includes('verify'));
});

test('115200bps で同期できなければ 57600bps で試す', async () => {
    const board = new FakeOptiboot({ syncAtBaud: 57600 });
    const result = await flashArduino({}, await readFile(HEX_PATH, 'utf8'), { open: (port, baud) => board.open(port, baud) });
    assert.deepEqual(board.opened, [115200, 57600]);
    assert.equal(result.baudRate, 57600);
    assert.equal(board.closed, 2, '失敗した方のポートも閉じる');
});

test('UNO（ATmega328P）でなければ、何も書き込まずにやめる', async () => {
    const board = new FakeOptiboot({ signature: [0x1e, 0x98, 0x01] });
    await assert.rejects(flashArduino({}, await readFile(HEX_PATH, 'utf8'), { open: (port, baud) => board.open(port, baud) }), /ATmega328P/u);
    assert.equal(board.pagesWritten, 0);
    assert.deepEqual(board.opened, [115200], '同期できたなら速さを変えて試し直さない');
});

test('読み返しが一致しなければ失敗として知らせる', async () => {
    const board = new FakeOptiboot({ corruptAt: PAGE_SIZE * 3 });
    await assert.rejects(flashArduino({}, await readFile(HEX_PATH, 'utf8'), { open: (port, baud) => board.open(port, baud) }), /一致しません（384 番地）/u);
    assert.equal(board.left, false, '失敗したら書き込みモードのまま（もう一度書き込める）');
});

test('どこにもつながらないときは、同期できないと知らせる', async () => {
    const board = new FakeOptiboot({ syncAtBaud: 0 });
    await assert.rejects(flashArduino({}, await readFile(HEX_PATH, 'utf8'), { open: (port, baud) => board.open(port, baud) }), /同期できません/u);
    assert.ok(board.resets >= 4, '途中でリセットし直す');
});
