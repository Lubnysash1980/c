# CYBRA V85 — блокчейн-контур основного бота
Це окремий захищений режим існуючого `cybra_trading_bot.mjs`, не переписаний бот. Канонічний великий `bottb/bot.js` та його дубль `+07.04.26 bot.js` зберігаються байт у байт від виправленого кандидата 44a5d5b6d1eeb9999977adb6e952b1ce7cf7e023. Вхід `--cybra-guard` завершується **до** завантаження ws/dotenv, старих таймерів, парламентського провайдера, самовідновлення та торгового MAIN. Нормальний legacy шлях не запускався і не підтверджений. npm start, PM2 та game API не змінені.

- `node cybra_trading_bot.mjs --cybra-guard paper`: оригінальні виділені функції CORE і Module 41, дві синтетичні ціни, відхилення шуму й повторів, збереження позиції при недостовірній ціні, блок нових входів при втраті chain/flow допуску, захисний вихід за підтвердженою синтетичною ціною. QA, не реальна торгівля.
- `node cybra_trading_bot.mjs --cybra-guard observe --public-read`: два BSC MAINNET RPC, finalized, parent, retest хеша, не сигнал купівлі. Реальні публічні дані тільки читання.
- `node cybra_trading_bot.mjs --cybra-guard flow --public-read`: передати JSON у stdin з полями `cold`, `hot` (публічні 0x-адреси, власні мітки), `token` (публічний ERC20 контракт, null для BNB), `anchor` (null для поточного finalized), `consent:true`. Два RPC, три фіналізовані блоки, успішні прямі BNB або вибрані ERC20 Transfer від транзакцій, ініційованих парою. Точні суми у raw units, decimals лише після звірки, неповнота блокує. Не повна історія, тип гаманця та біржова спрямованість не виводяться. Без seed, приватних ключів, API secrets, обміну коштів.
- `npm run test:trade-guard`: автономна перевірка без мережі.

MAINNET тут означає публічний блокчейн read-only; **live_order=false, financial_posting=false**. Вмикання бойового циклу потребує незалежного аудиту ВСІХ точок placeOrder/force-entry, реальної звірки позицій і окремого допуску. Немає обходу перевірок, автоматичного merge, dispatch або PM2. 

## V87 Binary Mixer
Data-only compact binary SHA encoding of ordered transaction hashes and exact uint256 values; independently compare two providers, parallelize block/parent (2 pairs) and three wallet block reads (3 pairs), RETEST remains mandatory. Same explicit guarded entry, not a financial mixer. No normal legacy mode or original bot source modified. Run `node --test qa/cybra-bot-fix/chain-guard.test.mjs qa/cybra-bot-fix/binary-mixer.test.mjs`.
