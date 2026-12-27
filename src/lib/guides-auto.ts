import type { Guide } from './guides.ts';

/**
 * 自动化内容流水线产出的指南。
 * 本文件由 scripts/editorial/build-auto-index.mjs 根据 data/editorial-guides/*.json 生成，
 * 请勿手工编辑；新增文章请运行 `node scripts/editorial/build-auto-index.mjs`。
 */
import guide0 from '../../data/editorial-guides/aes-gcm-ciphertext-differs.json' with { type: 'json' };
import guide1 from '../../data/editorial-guides/aes-gcm-decrypt-failure.json' with { type: 'json' };
import guide2 from '../../data/editorial-guides/age-calculator.json' with { type: 'json' };
import guide3 from '../../data/editorial-guides/android-css-alpha-order.json' with { type: 'json' };
import guide4 from '../../data/editorial-guides/android-user-agent-reduction.json' with { type: 'json' };
import guide5 from '../../data/editorial-guides/animated-gif-jpeg-frame.json' with { type: 'json' };
import guide6 from '../../data/editorial-guides/ascii-art.json' with { type: 'json' };
import guide7 from '../../data/editorial-guides/ball-tracker.json' with { type: 'json' };
import guide8 from '../../data/editorial-guides/base64-not-encryption.json' with { type: 'json' };
import guide9 from '../../data/editorial-guides/base64-query-plus-loss.json' with { type: 'json' };
import guide10 from '../../data/editorial-guides/base64-upload-missing-file.json' with { type: 'json' };
import guide11 from '../../data/editorial-guides/bcrypt.json' with { type: 'json' };
import guide12 from '../../data/editorial-guides/bcrypt-utf8-byte-limit.json' with { type: 'json' };
import guide13 from '../../data/editorial-guides/bmi-reference-not-diagnosis.json' with { type: 'json' };
import guide14 from '../../data/editorial-guides/browser-info.json' with { type: 'json' };
import guide15 from '../../data/editorial-guides/browser-language-header-mismatch.json' with { type: 'json' };
import guide16 from '../../data/editorial-guides/browser-reaction-test-latency.json' with { type: 'json' };
import guide17 from '../../data/editorial-guides/browser-zoom-viewport-width.json' with { type: 'json' };
import guide18 from '../../data/editorial-guides/btoa-chinese-utf8-error.json' with { type: 'json' };
import guide19 from '../../data/editorial-guides/calculator.json' with { type: 'json' };
import guide20 from '../../data/editorial-guides/calendar.json' with { type: 'json' };
import guide21 from '../../data/editorial-guides/click-speed.json' with { type: 'json' };
import guide22 from '../../data/editorial-guides/color-convert.json' with { type: 'json' };
import guide23 from '../../data/editorial-guides/cors-preflight-options-debug.json' with { type: 'json' };
import guide24 from '../../data/editorial-guides/cron-expression-basics.json' with { type: 'json' };
import guide25 from '../../data/editorial-guides/css-formatter.json' with { type: 'json' };
import guide26 from '../../data/editorial-guides/date-difference-rules.json' with { type: 'json' };
import guide27 from '../../data/editorial-guides/exam-clock.json' with { type: 'json' };
import guide28 from '../../data/editorial-guides/excel-workdays-weekend-makeup.json' with { type: 'json' };
import guide29 from '../../data/editorial-guides/fetch-failed-to-fetch.json' with { type: 'json' };
import guide30 from '../../data/editorial-guides/finance.json' with { type: 'json' };
import guide31 from '../../data/editorial-guides/focus-timer.json' with { type: 'json' };
import guide32 from '../../data/editorial-guides/fuel.json' with { type: 'json' };
import guide33 from '../../data/editorial-guides/hash-vs-encryption.json' with { type: 'json' };
import guide34 from '../../data/editorial-guides/html-formatter.json' with { type: 'json' };
import guide35 from '../../data/editorial-guides/http-204-json-parse-error.json' with { type: 'json' };
import guide36 from '../../data/editorial-guides/http-415-json-content-type.json' with { type: 'json' };
import guide37 from '../../data/editorial-guides/http-status.json' with { type: 'json' };
import guide38 from '../../data/editorial-guides/image-compress.json' with { type: 'json' };
import guide39 from '../../data/editorial-guides/image-convert.json' with { type: 'json' };
import guide40 from '../../data/editorial-guides/image-to-base64.json' with { type: 'json' };
import guide41 from '../../data/editorial-guides/ip-lookup.json' with { type: 'json' };
import guide42 from '../../data/editorial-guides/ip-reputation.json' with { type: 'json' };
import guide43 from '../../data/editorial-guides/jackson-generic-wrapper-linkedhashmap.json' with { type: 'json' };
import guide44 from '../../data/editorial-guides/jackson-null-int-default.json' with { type: 'json' };
import guide45 from '../../data/editorial-guides/jackson-unknown-json-property.json' with { type: 'json' };
import guide46 from '../../data/editorial-guides/javascript-date-off-by-one.json' with { type: 'json' };
import guide47 from '../../data/editorial-guides/javascript-emoji-length-count.json' with { type: 'json' };
import guide48 from '../../data/editorial-guides/jianfan.json' with { type: 'json' };
import guide49 from '../../data/editorial-guides/jpeg-exif-rotation-mismatch.json' with { type: 'json' };
import guide50 from '../../data/editorial-guides/jpeg-to-png-quality.json' with { type: 'json' };
import guide51 from '../../data/editorial-guides/js-formatter.json' with { type: 'json' };
import guide52 from '../../data/editorial-guides/json-bigint-stringify-error.json' with { type: 'json' };
import guide53 from '../../data/editorial-guides/json-codegen.json' with { type: 'json' };
import guide54 from '../../data/editorial-guides/json-duplicate-keys-overwrite.json' with { type: 'json' };
import guide55 from '../../data/editorial-guides/json-formatting-validation.json' with { type: 'json' };
import guide56 from '../../data/editorial-guides/json-key-order-hash.json' with { type: 'json' };
import guide57 from '../../data/editorial-guides/json-large-id-precision.json' with { type: 'json' };
import guide58 from '../../data/editorial-guides/json-large-integer-rounding.json' with { type: 'json' };
import guide59 from '../../data/editorial-guides/json-nested-unicode-escapes.json' with { type: 'json' };
import guide60 from '../../data/editorial-guides/json-parse-utf8-bom.json' with { type: 'json' };
import guide61 from '../../data/editorial-guides/json-to-csv-excel.json' with { type: 'json' };
import guide62 from '../../data/editorial-guides/json-xml-invalid-characters.json' with { type: 'json' };
import guide63 from '../../data/editorial-guides/json-xml-yaml.json' with { type: 'json' };
import guide64 from '../../data/editorial-guides/jwt-expiry-and-verification.json' with { type: 'json' };
import guide65 from '../../data/editorial-guides/lunar-converter.json' with { type: 'json' };
import guide66 from '../../data/editorial-guides/meme-generator.json' with { type: 'json' };
import guide67 from '../../data/editorial-guides/morse.json' with { type: 'json' };
import guide68 from '../../data/editorial-guides/nickname-text.json' with { type: 'json' };
import guide69 from '../../data/editorial-guides/palette-generator.json' with { type: 'json' };
import guide70 from '../../data/editorial-guides/password-strength.json' with { type: 'json' };
import guide71 from '../../data/editorial-guides/pinyin.json' with { type: 'json' };
import guide72 from '../../data/editorial-guides/pinyin-umlaut-keyboard.json' with { type: 'json' };
import guide73 from '../../data/editorial-guides/png-export-density.json' with { type: 'json' };
import guide74 from '../../data/editorial-guides/qrcode-safe-publishing.json' with { type: 'json' };
import guide75 from '../../data/editorial-guides/random-number-fairness.json' with { type: 'json' };
import guide76 from '../../data/editorial-guides/reaction-test.json' with { type: 'json' };
import guide77 from '../../data/editorial-guides/regex-chinese-word-boundary.json' with { type: 'json' };
import guide78 from '../../data/editorial-guides/regex-debugging-method.json' with { type: 'json' };
import guide79 from '../../data/editorial-guides/rmb-uppercase.json' with { type: 'json' };
import guide80 from '../../data/editorial-guides/rsa-encrypt.json' with { type: 'json' };
import guide81 from '../../data/editorial-guides/schulte-trainer.json' with { type: 'json' };
import guide82 from '../../data/editorial-guides/sensitive-check.json' with { type: 'json' };
import guide83 from '../../data/editorial-guides/sensitive-word-unicode-matching.json' with { type: 'json' };
import guide84 from '../../data/editorial-guides/strong-password-practices.json' with { type: 'json' };
import guide85 from '../../data/editorial-guides/symmetric-encrypt.json' with { type: 'json' };
import guide86 from '../../data/editorial-guides/symmetric-encrypt-params.json' with { type: 'json' };
import guide87 from '../../data/editorial-guides/text-diff-review.json' with { type: 'json' };
import guide88 from '../../data/editorial-guides/text-toolbox.json' with { type: 'json' };
import guide89 from '../../data/editorial-guides/text-transform.json' with { type: 'json' };
import guide90 from '../../data/editorial-guides/time-sync.json' with { type: 'json' };
import guide91 from '../../data/editorial-guides/timer.json' with { type: 'json' };
import guide92 from '../../data/editorial-guides/turkish-i-case-mapping.json' with { type: 'json' };
import guide93 from '../../data/editorial-guides/unicode-converter.json' with { type: 'json' };
import guide94 from '../../data/editorial-guides/unicode-normalization-text-dedup.json' with { type: 'json' };
import guide95 from '../../data/editorial-guides/unit-conversion-precision.json' with { type: 'json' };
import guide96 from '../../data/editorial-guides/unix-timestamp-seconds-milliseconds.json' with { type: 'json' };
import guide97 from '../../data/editorial-guides/upload-request-body-limit.json' with { type: 'json' };
import guide98 from '../../data/editorial-guides/url-encoding-guide.json' with { type: 'json' };
import guide99 from '../../data/editorial-guides/url-parse.json' with { type: 'json' };
import guide100 from '../../data/editorial-guides/uuid-generator.json' with { type: 'json' };
import guide101 from '../../data/editorial-guides/vocab-flash.json' with { type: 'json' };
import guide102 from '../../data/editorial-guides/wcag-contrast.json' with { type: 'json' };
import guide103 from '../../data/editorial-guides/workday.json' with { type: 'json' };
import guide104 from '../../data/editorial-guides/world-clock.json' with { type: 'json' };
import guide105 from '../../data/editorial-guides/xml-formatter.json' with { type: 'json' };
import guide106 from '../../data/editorial-guides/xpath-default-namespace.json' with { type: 'json' };
import guide107 from '../../data/editorial-guides/zodiac.json' with { type: 'json' };

export const AUTO_GUIDES: Guide[] = [
  guide0 as unknown as Guide,
  guide1 as unknown as Guide,
  guide2 as unknown as Guide,
  guide3 as unknown as Guide,
  guide4 as unknown as Guide,
  guide5 as unknown as Guide,
  guide6 as unknown as Guide,
  guide7 as unknown as Guide,
  guide8 as unknown as Guide,
  guide9 as unknown as Guide,
  guide10 as unknown as Guide,
  guide11 as unknown as Guide,
  guide12 as unknown as Guide,
  guide13 as unknown as Guide,
  guide14 as unknown as Guide,
  guide15 as unknown as Guide,
  guide16 as unknown as Guide,
  guide17 as unknown as Guide,
  guide18 as unknown as Guide,
  guide19 as unknown as Guide,
  guide20 as unknown as Guide,
  guide21 as unknown as Guide,
  guide22 as unknown as Guide,
  guide23 as unknown as Guide,
  guide24 as unknown as Guide,
  guide25 as unknown as Guide,
  guide26 as unknown as Guide,
  guide27 as unknown as Guide,
  guide28 as unknown as Guide,
  guide29 as unknown as Guide,
  guide30 as unknown as Guide,
  guide31 as unknown as Guide,
  guide32 as unknown as Guide,
  guide33 as unknown as Guide,
  guide34 as unknown as Guide,
  guide35 as unknown as Guide,
  guide36 as unknown as Guide,
  guide37 as unknown as Guide,
  guide38 as unknown as Guide,
  guide39 as unknown as Guide,
  guide40 as unknown as Guide,
  guide41 as unknown as Guide,
  guide42 as unknown as Guide,
  guide43 as unknown as Guide,
  guide44 as unknown as Guide,
  guide45 as unknown as Guide,
  guide46 as unknown as Guide,
  guide47 as unknown as Guide,
  guide48 as unknown as Guide,
  guide49 as unknown as Guide,
  guide50 as unknown as Guide,
  guide51 as unknown as Guide,
  guide52 as unknown as Guide,
  guide53 as unknown as Guide,
  guide54 as unknown as Guide,
  guide55 as unknown as Guide,
  guide56 as unknown as Guide,
  guide57 as unknown as Guide,
  guide58 as unknown as Guide,
  guide59 as unknown as Guide,
  guide60 as unknown as Guide,
  guide61 as unknown as Guide,
  guide62 as unknown as Guide,
  guide63 as unknown as Guide,
  guide64 as unknown as Guide,
  guide65 as unknown as Guide,
  guide66 as unknown as Guide,
  guide67 as unknown as Guide,
  guide68 as unknown as Guide,
  guide69 as unknown as Guide,
  guide70 as unknown as Guide,
  guide71 as unknown as Guide,
  guide72 as unknown as Guide,
  guide73 as unknown as Guide,
  guide74 as unknown as Guide,
  guide75 as unknown as Guide,
  guide76 as unknown as Guide,
  guide77 as unknown as Guide,
  guide78 as unknown as Guide,
  guide79 as unknown as Guide,
  guide80 as unknown as Guide,
  guide81 as unknown as Guide,
  guide82 as unknown as Guide,
  guide83 as unknown as Guide,
  guide84 as unknown as Guide,
  guide85 as unknown as Guide,
  guide86 as unknown as Guide,
  guide87 as unknown as Guide,
  guide88 as unknown as Guide,
  guide89 as unknown as Guide,
  guide90 as unknown as Guide,
  guide91 as unknown as Guide,
  guide92 as unknown as Guide,
  guide93 as unknown as Guide,
  guide94 as unknown as Guide,
  guide95 as unknown as Guide,
  guide96 as unknown as Guide,
  guide97 as unknown as Guide,
  guide98 as unknown as Guide,
  guide99 as unknown as Guide,
  guide100 as unknown as Guide,
  guide101 as unknown as Guide,
  guide102 as unknown as Guide,
  guide103 as unknown as Guide,
  guide104 as unknown as Guide,
  guide105 as unknown as Guide,
  guide106 as unknown as Guide,
  guide107 as unknown as Guide,
];
