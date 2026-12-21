// Шифрует js/data.js для публикации: node tools/encrypt.mjs js/data.js out/js/data.enc.js
// Пароль — из переменной MLND_PASS.
import fs from 'node:fs';
import { webcrypto as c } from 'node:crypto';
const [src, out] = process.argv.slice(2);
const pass = process.env.MLND_PASS;
if (!pass) { console.error('Нет пароля: задай MLND_PASS'); process.exit(1); }
const w = {}; new Function('window', fs.readFileSync(src, 'utf8'))(w);
if (!w.MLND2_SEED) { console.error('В ' + src + ' нет window.MLND2_SEED'); process.exit(1); }
const iter = 600000, salt = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
const base = await c.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
const key = await c.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const ct = await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(w.MLND2_SEED)));
const b = x => Buffer.from(x).toString('base64');
fs.writeFileSync(out, `/* 3MLND·лента: данные зашифрованы (AES-256-GCM, PBKDF2-SHA256 ${iter}). Без пароля не читаются. */\nwindow.MLND_ENC = ${JSON.stringify({ v: 1, iter, salt: b(salt), iv: b(iv), ct: b(ct) })};\n`);
console.log('Зашифровано →', out);
