# Security Summary

**Reviewed Files**: 48
**Issues Resolved**: 31

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Open Redirect | `coach/server.js`, `shared/server.js`, `start.js` | 56 | Prefix stripping on `/coach//evil.com` left a double leading slash in the `Location` header, redirecting browsers off-origin. | High | Fixed | Normalized stripped prefix paths to a single leading `/` in `coach/server.js`, `start.js`, and `ctx.redirect` in `shared/server.js`. |
| CSRF Bypass | `shared/server.js`, `shared/academy.js`, `shared/member-wellness.js` | 311 | Any `Authorization: Bearer` or `x-api-key` header bypassed `sec-fetch-site` and `Origin` checks on cookie-authenticated routes; `academy.js` and `member-wellness.js` also lacked `sec-fetch-site` and `Referer` checks. | High | Fixed | Enforced unconditional `sec-fetch-site === 'cross-site'` and `'null'` origin rejection across all guards, and restricted API-key CSRF exemption solely to non-cookie `/v1/` routes. |
| CSS Injection & Mass Assignment | `coach/server.js`, `shared/db.js`, `shared/public/ui/ui.js` | 106, 522, 160 | `POST/PUT /api/members` spread arbitrary request properties (`...b`) into `db.createUser`/`updateUser`, allowing non-hex CSS injection payloads in `avatar_color` and unvalidated fields to reach `style="--c:..."`. | High | Fixed | Added `pickMemberFields()` allowlisting and strict `#RRGGBB` hex validation in `coach/server.js`, `shared/db.js`, and `ui.js`. |
| Prototype Pollution & Deep JSON | `shared/server.js` | 54, 419 | `readBody` and `ctx.query` retained `__proto__`, `constructor`, and `prototype` keys from incoming JSON/form/query inputs without depth caps. | High | Fixed | Added `stripUnsafeKeys()` filtering prototype keys and rejecting payloads deeper than 24 levels across JSON, form-urlencoded, and query objects. |
| Host & Forwarded-Host Spoofing | `start.js`, `shared/server.js`, `shared/proxy.js`, `shared/academy.js`, `shared/member-wellness.js` | 104, 313, 19 | Malformed `Host` and `X-Forwarded-Host` headers could enter URL construction and proxy forwarding without hostname format validation. | Medium | Fixed | Added `isValidHostHeader()` validation at the `start.js` gateway, `shared/server.js` request dispatcher, `shared/proxy.js`, `academy.js`, and `member-wellness.js`. |
| Google ID Token Issuer Check | `members/server.js` | 262 | `verifyGoogleIdToken` verified `aud`, `email_verified`, and `exp` without verifying the `iss` issuer claim. | Medium | Fixed | Enforced `iss` matching `'https://accounts.google.com'` or `'accounts.google.com'` when present or when calling Google's endpoint. |
| Dotfiles & Source Map Exposure | `shared/server.js` | 525 | Static asset lookup did not explicitly reject dot-prefixed segments (`.env`, `.git`), `.map` source maps, semicolon path delimiters, or `.db`/`.bak` files. | Medium | Fixed | Blocked dot-segments, `;` delimiters, `.map`, `.env`, and backup/database extensions in static asset routing with HTTP `404`/`400` JSON (`no-store`). |
| Legacy XSS Header & Impersonation / API Rate Limits | `shared/server.js`, `members/server.js`, `coach/server.js`, `shared/db.js` | 150, 126, 266, 405 | Emitted deprecated `X-XSS-Protection: 1; mode=block`, lacked rate limits on `/impersonate` and `/v1/` API-key routes, and `verifyPassword` accepted object/oversized inputs into `scryptSync`. | Medium | Fixed | Updated `X-XSS-Protection` to `0`, added IP rate limits + hex token validation on `/impersonate` and `/v1/`, and rejected non-scalar/oversized passwords in `verifyPassword`. |
| Image Metadata & Polyglot Uploads | `shared/storage.js` | 93, 135, 212, 273 | Uploaded PNG/JPEG/WebP files were persisted verbatim after magic-byte inspection, leaving EXIF/GPS/XMP/IPTC/tEXt metadata and trailing bytes after `IEND`/`EOI` intact. | Medium | Fixed | Added `stripPngMetadata`, `stripJpegMetadata`, and `stripWebpMetadata` inside `sanitizeBinaryPayload()` wired into `parseDataUrl()` and `putObject()`. |
| Active PDF & Polyglot Content | `shared/storage.js`, `storage/server.js`, `shared/server.js` | 259, 108, 480 | PDF validation checked only the `%PDF-` header without requiring `%%EOF` or rejecting embedded `/JavaScript`/`/OpenAction` triggers, and served PDFs `inline`. | High | Fixed | Enforced structural `%%EOF` + active-action blocklist in `validatePdfBuffer()` and switched served PDF `Content-Disposition` to `attachment; filename="document.pdf"`. |
| Unsanitized Upload Filename & Key Symlinks | `members/server.js`, `shared/storage.js` | 538, 281, 326 | `saveInsuranceHandler` persisted client-supplied `file_name` without directory stripping or extension alignment, and `resolveSafeKey` lacked `fs.realpathSync` symlink checks. | Medium | Fixed | Added `sanitizeFileName()` forcing `path.basename` + verified extension lock in `members/server.js:538`, and added `fs.realpathSync` checks in `resolveSafeKey()`. |
| Unbounded Internal Storage `maxBytes` & JSON | `storage/server.js` | 133, 139 | `/internal/objects` lacked dedicated JSON parse error handling and honored unbounded `body.maxBytes` values. | Low | Fixed | Handled malformed JSON with HTTP 400 and clamped `maxBytes` to `[1024, 2500000]`. |
| Weak Password Policy | `coach/server.js` | 461, 555 | Coach member creation and password reset accepted 4-character passwords while client forms and member routes required 6 characters. | Medium | Fixed | Raised the minimum member password length enforced by `POST /api/members` and `POST /api/members/:id/password` to 6 characters. |
| Plaintext API Key Storage | `shared/db.js`, `coach/server.js` | 1296, 281 | API keys (`arslan_*`) were stored in plaintext inside SQLite and accepted unvalidated `permissions`/`name` inputs. | Medium | Fixed | Stored API keys as SHA-256 digests with masked previews in `shared/db.js` and restricted `name` length and `permissions` (`read` / `write`) in `coach/server.js`. |
| Error Information Disclosure | `shared/server.js`, `storage/server.js` | 518, 147 | Unhandled or database errors on HTTP 500 responses returned raw `err.message` strings to clients. | Medium | Fixed | Masked all `status >= 500` responses with generic Persian internal-error text while continuing to log server-side details. |
| Unhandled Storage Decoding Crash | `storage/server.js` | 71, 95 | `decodeURIComponent()` on `/s/:token` ran without `try/catch` inside an unguarded async HTTP listener, causing malformed percent sequences to fail unhandled. | Medium | Fixed | Wrapped token decoding in `try/catch` returning HTTP 400 and wrapped the async storage server listener in a top-level error boundary. |
| Symlink Escape in Static Files | `shared/server.js` | 538 | Static file resolution checked lexical `path.resolve` containment without resolving filesystem symlinks. | Medium | Fixed | Added `fs.realpathSync` resolution checks for both public roots and target files before serving static assets. |
| Unbounded Year & URL Scheme Sinks | `coach/server.js`, `members/server.js`, `shared/public/ui/ui.js`, `shared/public/ui/sport-catalog.js` | 99, 54, 223, 20 | Unvalidated `year` query strings (`Infinity`, strings) entered `Content-Disposition` headers and queries, and client helpers lacked URL scheme validation on `downloadFile` and sport catalog links. | Medium | Fixed | Added `parseYearParam` (`1200..2200` integer check) on server endpoints and restricted `http:`/`https:`/`blob:` schemes in client helpers. |
| WebView Mixed Content & Intent Hardening | `app/src/main/java/com/example/ui/screens/DojoPortalScreen.kt` | 1415, 1511 | Android `WebView` allowed compatibility mixed content, top-level `javascript:` navigation, and unstripped `intent:` URI selectors. | Medium | Fixed | Switched to `MIXED_CONTENT_NEVER_ALLOW`, blocked `javascript:` navigation in `shouldOverrideUrlLoading`, and stripped `component`/`selector` on `CATEGORY_BROWSABLE` intents. |
| Prototype-Key Route & Schema Lookup | `shared/academy.js`, `shared/server.js` | 132, 232 | `schema[kind]` and `routes[method]` indexed plain objects directly without own-property checks, allowing `constructor` or `toString` path segments to trigger unhandled 500 `TypeError`s. | Medium | Fixed | Replaced direct indexing with `Object.hasOwn(schema, kind)` and `Object.hasOwn(routes, matchMethod)` across reads, writes, deletes, and HTTP method dispatch. |
| Password Type/Length Hashing DoS | `shared/db.js`, `coach/server.js`, `members/server.js`, `shared/academy.js` | 398, 406, 1344 | `hashPassword` coerced non-string values and accepted multi-megabyte strings into `scryptSync`; registration, password reset, and `apiKeyUser` also lacked upper length bounds. | High | Fixed | Enforced `typeof password === 'string'` with `<= 512` byte/char limits in `hashPassword`/`verifyPassword`, enforced 6–512 (member) and 12–512 (admin/staff) length checks on write routes, and rejected API keys > 256 chars. |
| Attendance Calendar, Batch Atomicity & Filter Validation | `coach/server.js` | 677, 724, 902 | Attendance accepted impossible calendar dates (e.g. `2026-02-31`), lacked an entry array cap, committed partial batches on invalid mid-batch status, and `/api/tuition/receipts` & `/api/progress` accepted non-integer filters. | Medium | Fixed | Added real-calendar validation via `isValidIsoDate()`, capped batch attendance to 500 rows with pre-validation + `BEGIN IMMEDIATE` transaction rollback, and enforced integer `year`/`month` checks. |
| Client Insurance Data-URI Guard | `coach/public/dashboard.js`, `members/public/panel.js` | 684, 1040 | Rendered `ins.file_data` directly into `href`/`src` attributes without verifying an allowed image/PDF base64 `data:` URI format. | Medium | Fixed | Restricted rendered `file_data` strictly to `/^data:(?:image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i`. |
| Android Export Traversal & HTTP Download Guard | `app/src/main/java/com/example/ui/screens/DojoPortalScreen.kt` | 1819, 1841 | Export filenames like `..` could escape the `exports/` cache subdirectory, and `downloadAndShareFile` attached WebView cookies without strictly validating `https://` and dojo host allowlisting across redirects. | High | Fixed | Added `trimStart('.')`, `canonicalPath` containment inside `cacheDir/exports/`, strict `https://` + `arsalan.up.railway.app` host/redirect checks, and 15 MB / 10 MB size caps. |
| Missing Per-Account Brute-Force Lockout & Security Logging | `shared/security.js`, `shared/academy.js`, `coach/server.js`, `members/server.js` | 1, 659, 243, 403 | Login rate limiting tracked only client IP, allowing distributed password guessing against a single account with no structured security event trail. | High | Fixed | Added bounded per-account lockout (`isAccountLocked`, `recordFailedLogin`, `clearFailedLogins`; 8 attempts/15m on member/coach, 5 on admin) and masked structured `[SECURITY]` JSON event logs that never record passwords, tokens, or cookies. |
| Wildcard CORS on Signed Private Storage | `storage/server.js` | 29, 49 | Signed media endpoint `/s/:token` emitted `Access-Control-Allow-Origin: *` for any origin instead of restricting cross-origin reads to trusted origins. | Medium | Fixed | Replaced wildcard CORS with `allowedMediaOrigins()` allowlist (`STORAGE_ALLOWED_ORIGINS`, `MEMBERS_SITE_URL`, `COACH_SITE_URL`) and `Vary: Origin`, while keeping `Cross-Origin-Resource-Policy: cross-origin` only on short-lived signed tokens and `same-site` on `/internal/*`. |
| Unescaped Tooltip HTML & External Video URLs | `members/public/StackedBars.js`, `members/public/index.html` | 343, 427 | Tooltip labels/values in `StackedBars.js` were interpolated directly into `innerHTML`, and the landing honours showcase read the wrong response field (`d.honours` instead of `d.items`) without validating external video URLs. | Medium | Fixed | Added `escHtml()` escaping in `StackedBars.js`, fixed `loadHonoursShowcase()` to read `d.items` with matching schema fields, and validated `video_url` as `https://` without embedded credentials. |
| Jalali Dashboard Aggregation Bugs | `shared/academy.js` | 415, 429 | `memberSeries` compared Gregorian `created_at` against Jalali `y-m`, and `monthAtt` compared the Persian month number to the Jalali year (`1405`), causing empty/incorrect monthly charts. | Medium | Fixed | Converted dates with `toJalali()` and matched both Jalali year and month consistently using indexed `Map` grouping. |
| Unbounded Caches, N+1 Queries & Missing Indexes | `shared/db.js`, `shared/server.js`, `shared/academy.js`, `members/server.js` | 399, 467, 938, 1269 | Presence cache, rate buckets, and static cache lacked upper caps; announcements/plans/club matrix/person detail ran N+1 queries; query limits lacked upper bounds. | Medium | Fixed | Added 6 composite SQLite indexes, bounded `_presenceTouchCache` (5000), `_rateBuckets` (10000), and `_staticCache` (150), batched all listed queries, clamped `limit` values, and added bounded TTL caching (`shared/cache.js`) with invalidation. |
| External Font CDN Dependency & WebP Stream Mismatch | `shared/server.js`, `members/public/*.html`, `coach/public/*.html` | 237, 330 | Pages loaded Vazirmatn from `cdn.jsdelivr.net` (blocked by tightened CSP), and WebP content negotiation initially streamed `filePath` (PNG) with the `.webp` `Content-Length`. | High | Fixed | Migrated all 4 pages to self-hosted preloaded Vazirmatn (`/ui/fonts/vazirmatn.css`), dropped `cdn.jsdelivr.net`/`fonts.googleapis.com` from CSP, and fixed `sendFile` to stream `effectivePath` with matching `Content-Length`. |
| Encrypted Backup & Optional HTTPS Redirect | `shared/crypto-box.js`, `scripts/backup-encrypted.js`, `shared/server.js` | 1, 1, 170 | Operators had no built-in AES-256-GCM encrypted SQLite snapshot utility or env-driven HTTP-to-HTTPS redirect option. | Medium | Fixed | Added `shared/crypto-box.js` and `scripts/backup-encrypted.js` (`VACUUM INTO` + AES-256-GCM, `0o600`, temp cleanup) driven solely by `ARSLAN_ENCRYPTION_KEY`, plus optional `FORCE_HTTPS=1` 301 redirect and `X-DNS-Prefetch-Control`/`X-Permitted-Cross-Domain-Policies` headers. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| SQL Injection Prevention | `shared/db.js`, `shared/academy.js`, `shared/member-wellness.js`, `coach/server.js`, `members/server.js` | All SQLite queries bind user input with `?` parameterized placeholders; table and column identifiers come solely from static allowlists. |
| Password & Session Security | `shared/db.js`, `shared/auth-session.js` | Passwords use per-user 16-byte salts with `scrypt` and `crypto.timingSafeEqual`; sessions use high-entropy `HttpOnly`, `SameSite=Lax` tokens with sliding renewal and rate limiting. |
| Isolated File Storage & Upload Hardening | `shared/storage.js`, `storage/server.js`, `members/server.js` | Uploads enforce strict MIME + magic-byte + binary structure checks, strip PNG/JPEG/WebP metadata and trailing bytes, reject active PDFs, lock sanitized display filenames to verified extensions, write under randomized 16-byte hex names outside `public/` (`0o700`/`0o600`), and serve only with `nosniff`, `CSP: default-src 'none'; sandbox`, and expiring HMAC tokens. |
| CSV Formula Neutralization | `coach/server.js`, `shared/public/ui/academy.js` | Spreadsheet exports neutralize leading `=`, `+`, `-`, and `@` (including after whitespace/BOM) across all CSV endpoints. |
| Concurrency & Atomicity Controls | `shared/db.js`, `shared/academy.js`, `coach/server.js` | Single-use impersonation tokens consume atomically (`DELETE ... RETURNING`), product orders decrement stock atomically inside transactions (`stock >= qty`), and batch attendance commits/rolls back inside `BEGIN IMMEDIATE`. |
| Environment Secrets | `coach/server.js`, `.env.example`, `start.js`, `shared/crypto-box.js` | API keys, encryption keys, and proxy/storage secrets are read exclusively from `process.env` with safe fallback states and zero hardcoded credentials. |
| Compression, Self-Hosted Fonts & WebP Delivery | `shared/server.js`, `members/public/*.html`, `coach/public/*.html` | Brotli (`br`) with Gzip fallback, transparent WebP negotiation (`Vary: Accept-Encoding, Accept`), preloaded self-hosted Vazirmatn fonts with 1-year `immutable` caching, and zero external font CDN origins in CSP. |

## PoC Verification

### Open Redirect Normalization on Prefix Stripping
#### Summary
| Field | Value |
|---|---|
| Issue Type | Open Redirect |
| Impact | High |
| Affected File | `coach/server.js:55-60`, `shared/server.js:436-442`, `start.js:162-165` |
| Test Scenario | `GET http://127.0.0.1:4474/coach//evil.com` (with `redirect: 'manual'`) |

#### How It Was Fixed
Stripped prefix paths now collapse all leading slashes down to a single `/` (`'/' + ...replace(/^\/+/, '')`), and `ctx.redirect` normalizes protocol-relative `//` targets before writing the `Location` header.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `GET /coach//evil.com` hits `coach/server.js` `onRequest`. | Matched by `url.pathname.startsWith('/coach/')`. |
| 2 | `url.pathname.slice('/coach'.length).replace(/^\/+/, '')` strips extra leading slashes at `coach/server.js:56`. | `target` evaluates to `'/evil.com'`. |
| 3 | Response returns HTTP `307` with `Location: /evil.com` (verified in `tests/production-hardening.js`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Double-slash prefix redirects can no longer emit off-origin `//host` `Location` headers.

---

### Cookie-Route CSRF Bypass via Dummy Authorization Header
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Site Request Forgery (CSRF) Bypass |
| Impact | High |
| Affected File | `shared/server.js:296-330`, `shared/academy.js:481-501`, `shared/member-wellness.js:22-40` |
| Test Scenario | `POST /coach/api/members` carrying coach session cookie, `Authorization: Bearer spoofed-non-v1`, and `sec-fetch-site: cross-site` |

#### How It Was Fixed
`verifySameOrigin` now rejects `sec-fetch-site: cross-site` unconditionally before checking headers and limits header-based Origin omission strictly to uncookied `/v1/` routes; `academy.js` and `member-wellness.js` also block `cross-site` and `'null'` origins.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /coach/api/members` enters `shared/server.js` `handle()` at line 383. | Enters `verifySameOrigin({ req })`. |
| 2 | `secFetchSite === 'cross-site'` triggers immediately at `shared/server.js:299` before any header check. | `verifySameOrigin` returns `false`. |
| 3 | Request terminates with HTTP `403` and no DB write occurs (verified in `tests/production-hardening.js`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Cross-site requests carrying fake `Bearer` or `x-api-key` headers cannot bypass CSRF enforcement on cookie-authenticated routes.

---

### Mass Assignment & CSS Injection via `avatar_color`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Mass Assignment / CSS Property Injection |
| Impact | High |
| Affected File | `coach/server.js:106-151`, `shared/db.js:522-528,577-586`, `shared/public/ui/ui.js:160-174` |
| Test Scenario | `POST /coach/api/members` with `avatar_color: "#000;background:url(https://evil.example)"` |

#### How It Was Fixed
Member creation and update handlers now copy only allowlisted attributes via `pickMemberFields()`, both API and DB layers enforce `/^#[0-9a-fA-F]{6}$/`, and `UI.avatar()` re-validates hex color format before building `style="--c:..."`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /coach/api/members` passes request body to `pickMemberFields(b)` at `coach/server.js:460`. | Enters `avatar_color` validation block. |
| 2 | `/^#[0-9a-fA-F]{6}$/.test(c)` returns `false` at `coach/server.js:144`. | Throws HTTP `400` error (`کد رنگ آواتار نامعتبر است`). |
| 3 | Client `UI.avatar()` also rejects non-hex colors at `shared/public/ui/ui.js:161` and falls back to `#e2483d`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither member creation/update payloads nor legacy rendered records can inject CSS rules into avatar inline styles.

---

### Malformed Storage Token Crash & Unbounded Year Validation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unhandled Input Exception / Header Value Validation |
| Impact | Medium |
| Affected File | `storage/server.js:71-98`, `coach/server.js:99-104`, `members/server.js:54-59` |
| Test Scenario | `GET /s/%E0%A4%A` against isolated storage server and `GET /coach/api/export/progress?year=Infinity` |

#### How It Was Fixed
Wrapped `decodeURIComponent` and request dispatch in `storage/server.js` inside structured `try/catch` guards, masked 5xx errors in `shared/server.js` and `storage/server.js`, and enforced integer year parsing (`1200..2200`) via `parseYearParam`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `GET /s/%E0%A4%A` hits `storage/server.js:95`. | `decodeURIComponent` throws `URIError` inside `try/catch`. |
| 2 | Catch block returns HTTP `400` JSON (`توکن فایل نامعتبر است`) without crashing the storage process. | **Handled Safely** |
| 3 | `GET /coach/api/export/progress?year=Infinity` fails `Number.isInteger` in `parseYearParam` (`coach/server.js:102`) and returns `400`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Malformed percent-encoded tokens and non-integer year parameters fail deterministically with HTTP `400`.

---

### Hashed API Key Persistence
#### Summary
| Field | Value |
|---|---|
| Issue Type | Plaintext Credential Storage |
| Impact | Medium |
| Affected File | `shared/db.js:1277-1324`, `coach/server.js:226-235` |
| Test Scenario | Create key via `POST /coach/api/api-keys`, authenticate `GET /v1/stats` with `x-api-key`, and inspect `GET /coach/api/api-keys` |

#### How It Was Fixed
`db.createApiKey` now hashes keys with SHA-256 alongside a masked preview (`sha256:<digest>:<preview>`), `db.apiKeyUser` looks up incoming keys by digest, and `coach/server.js` validates `name` and `permissions` (`read`/`write`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Coach creates an API key (`Audit Key`, `read`) and receives the one-time `arslan_...` secret. | Database stores `sha256:<digest>:<masked>`. |
| 2 | `GET /v1/stats` sends `x-api-key: <token>` -> `apiKeyUser` matches SHA-256 digest at `shared/db.js:1299`. | Returns HTTP `200`. |
| 3 | `GET /coach/api/api-keys` returns only masked previews (verified in `tests/production-hardening.js`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Raw API keys are only returned once at creation time and are protected at rest via SHA-256 hashing.

---

### Image Metadata Stripping, Active PDF Rejection & Traversal Filename Sanitization
#### Summary
| Field | Value |
|---|---|
| Issue Type | Polyglot Upload / Metadata Leakage / Active Document Content / Path Traversal |
| Impact | High |
| Affected File | `shared/storage.js:93-348`, `members/server.js:520-530`, `storage/server.js:108,133-143`, `shared/server.js:459` |
| Test Scenario | Upload PNG containing `tEXt` metadata + trailing `<?php ... ?>`, upload PDF with `/OpenAction /JavaScript`, upload insurance file named `../../evil/ins-1405.php`, and call `resolveSafeKey('../../etc/passwd')` |

#### How It Was Fixed
`sanitizeBinaryPayload()` strips PNG metadata chunks (`eXIf`/`tEXt`/`iTXt`/`zTXt`/`tIME`/`iCCP`) and post-`IEND` bytes, strips JPEG `APP1`–`APP13`/`APP15`/`COM` and post-`EOI` bytes, strips WebP `EXIF`/`XMP `/`ICCP` chunks and `VP8X` flags, and rejects PDFs without `%%EOF` or containing `/JavaScript`/`/JS`/`/OpenAction`/`/Launch`/`/AA`. `members/server.js` sanitizes `file_name` via `sanitizeFileName()` locked to the verified binary extension, and `resolveSafeKey()` verifies `fs.realpathSync` containment.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/me/photo` receives PNG with injected `tEXt` secret + trailing PHP payload after `IEND`. | `parseDataUrl()` invokes `stripPngMetadata()` at `shared/storage.js:318`. |
| 2 | Only safe visual chunks (`IHDR`, `IDAT`, `IEND`, etc.) are retained; `GET /api/me/photo` contains neither `SECRET_GPS_EXIF_DATA` nor `<?php`. | **Handled Safely** |
| 3 | `POST /api/me/insurance` receives PDF with `/OpenAction /JavaScript` -> `validatePdfBuffer()` throws `400` at `shared/storage.js:267`. | **Handled Safely** |
| 4 | Valid PDF named `../../evil/ins-1405.php` is sanitized via `sanitizeFileName()` (`members/server.js:529`) to `ins-1405.pdf`, stored under a random 16-byte hex key outside `public/`, and served with `Content-Disposition: attachment; filename="document.pdf"` and `CSP: default-src 'none'; sandbox` (`tests/security-storage-performance.js`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Uploaded images/PDFs undergo structural verification and metadata stripping, dangerous PDF actions are blocked, filenames and keys cannot traverse directories, and all stored objects remain isolated outside web roots with non-executable headers.

---

### Prototype Pollution, Host Header Spoofing & Static Artifact Exposure
#### Summary
| Field | Value |
|---|---|
| Issue Type | Prototype Pollution / Host Header Injection / Sensitive File Exposure / Google Issuer Validation |
| Impact | High |
| Affected File | `shared/server.js:54-71,313-336,522-532`, `start.js:104-107`, `shared/proxy.js:13-36`, `members/server.js:262-266`, `shared/db.js:405-408` |
| Test Scenario | Submit `{"__proto__":{"polluted":true}}`, send `Host: evil.com/@bad`, request `/.env`, `/.git/config`, `/ui/ui.js.map`, `/backup.sql`, and pass spoofed Google `iss: "https://evil.example"` |

#### How It Was Fixed
`stripUnsafeKeys()` filters `__proto__`, `constructor`, and `prototype` keys recursively across request JSON, form bodies, and query parameters; `isValidHostHeader()` validates host syntax at both `start.js` and internal servers; static routing blocks dotfiles, source maps, semicolons, and database/backup extensions; `verifyGoogleIdToken()` enforces Google `iss` validation; and `verifyPassword()` rejects object/oversized inputs before hashing.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | JSON payload containing `__proto__` / `constructor` arrives at `readBody()` (`shared/server.js:88`) -> `stripUnsafeKeys()`. | Polluting keys are dropped (`({}).polluted === undefined`). |
| 2 | `GET /ui/ui.js` with `Host: evil.com/@bad` hits `start.js:104` -> `isValidHostHeader` returns `false`. | Terminates immediately with HTTP `400`. |
| 3 | `GET /.env`, `/.git/config`, `/ui/ui.js.map`, `/backup.sql` reach `shared/server.js:526` -> blocked dot/extension rules return HTTP `404`/`400`. | **Handled Safely** |
| 4 | `POST /api/auth/google` with `iss: "https://evil.example"` fails at `members/server.js:262` and returns HTTP `401` (verified in `tests/google-auth.js` and `tests/security-storage-performance.js`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Prototype keys, spoofed host headers, sensitive static artifacts, non-Google token issuers, and oversized/non-scalar password inputs are blocked at ingress.

---

### Prototype-Key Schema Lookup, Password Hashing Bounds & Batch Attendance Atomicity
#### Summary
| Field | Value |
|---|---|
| Issue Type | Prototype Lookup Error / Hashing DoS / Partial Batch Commit |
| Impact | High |
| Affected File | `shared/academy.js:132,232,559`, `shared/server.js:232`, `shared/db.js:398-415,1344`, `coach/server.js:677-735`, `members/server.js:469,565` |
| Test Scenario | `GET /admin/api/records/constructor`, `POST /api/register` with non-string / 250 KB password, `POST /coach/api/attendance` with `2026-02-31` and mid-batch invalid status, and 10-way / 6-way parallel race bursts (`tests/pentest-exhaustive.js`) |

#### How It Was Fixed
Replaced plain-object indexing with `Object.hasOwn` in `academy.js` and `server.js`, added strict `string` + `<= 512` checks in `hashPassword` / `verifyPassword` and write handlers, added calendar date validation and `BEGIN IMMEDIATE` transaction wrapping for attendance batches, and verified atomic single-use impersonation + stock decrements under parallel load.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `GET /admin/api/records/constructor` hits `canRead`/`visible` at `shared/academy.js:132`. | `Object.hasOwn(schema, kind)` returns `false` -> HTTP `404`/`400` without `TypeError`. |
| 2 | `POST /api/register` submits `{ password: { x: 1 } }` or `'A'.repeat(250000)`. | Rejected with HTTP `400` before `scryptSync` runs. |
| 3 | `POST /coach/api/attendance` receives one valid row followed by `status: "invalid"`. | Pre-validation aborts with HTTP `400`; `ROLLBACK` preserves pre-existing DB state. |
| 4 | 10 concurrent `POST /impersonate` calls & 6 concurrent `orders` calls (`stock=3`) execute in `tests/pentest-exhaustive.js`. | Strictly 1 impersonation token succeeds (9 get `401`) and strictly 3 orders succeed (3 get `409`, `stock === 0`). |

#### Conclusion
**Fix Verified** - Prototype-key routes, password DoS payloads, invalid batch mutations, and parallel token/inventory races are prevented deterministically.

---

### Android Export Containment, HTTPS Download Guard & Client Insurance Data-URI Validation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Client Data-URI Injection / Export Path Traversal / Insecure Cookie Forwarding |
| Impact | High |
| Affected File | `app/src/main/java/com/example/ui/screens/DojoPortalScreen.kt:1819-1955`, `coach/public/dashboard.js:684`, `members/public/panel.js:1040` |
| Test Scenario | `Content-Disposition` / data-URI filename `../../..`, `http://` download URLs, and non-image/PDF `ins.file_data` (`javascript:...`) |

#### How It Was Fixed
`sanitizeExportFileName` trims leading dots and strips unsafe path characters, `resolveContainedExportTarget` verifies `canonicalPath` containment inside `cacheDir/exports/`, `isAllowedDojoDownloadUrl` enforces `https://` + `arsalan.up.railway.app` across redirects with size limits, and both web UI panels validate `ins.file_data` against an image/PDF base64 `data:` regex before DOM interpolation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious filename `..` enters `sanitizeExportFileName()` at `DojoPortalScreen.kt:1825`. | Leading dots are stripped and fallback filename is returned; `resolveContainedExportTarget()` confirms `canonicalPath` stays inside `cacheDir/exports/`. |
| 2 | Non-HTTPS or off-host download/redirect URL enters `downloadAndShareFile()` at `DojoPortalScreen.kt:1850`. | `isAllowedDojoDownloadUrl()` rejects before attaching `CookieManager` headers. |
| 3 | Web UI renders `ins.file_data` in `coach/public/dashboard.js:684` and `members/public/panel.js:1040`. | Regex rejects non-matching schemes/MIME types and falls back to `#`. |

#### Conclusion
**Fix Verified** - Exported files cannot escape the Android cache sandbox, downloads never leak WebView cookies over `http://` or external hosts, and client UI rejects unsafe insurance URIs.

---

### Account Lockout, Brotli/WebP Negotiation, Encrypted Backup & Jalali Chart Fixes
#### Summary
| Field | Value |
|---|---|
| Issue Type | Brute-Force Protection / Response Framing / Data Accuracy / Backup Encryption |
| Impact | High |
| Affected File | `shared/security.js`, `shared/server.js:327-336`, `shared/academy.js:415-445`, `scripts/backup-encrypted.js`, `storage/server.js:49-61` |
| Test Scenario | 8 failed logins from varying IPs, `Accept: image/webp` on `/ui/icons/club-logo.png`, `Accept-Encoding: br` on JSON API, `FORCE_HTTPS=1` with `x-forwarded-proto: http`, AES-256-GCM backup round-trip, and `GET /admin/api/dashboard` with current-month attendance |

#### How It Was Fixed
Added per-account lockout and masked security logs across admin/coach/member logins, fixed `sendFile` to stream `effectivePath` for negotiated WebP assets, restricted storage CORS to configured origins, converted `dashboardData` series to `toJalali()`, and added `scripts/backup-encrypted.js` using `VACUUM INTO` + AES-256-GCM.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | 8 failed login attempts against one username from different IPs trigger `recordFailedLogin()`. | Account locks for 15 minutes (`isAccountLocked().locked === true`); clears on valid login. |
| 2 | `GET /ui/icons/club-logo.png` with `Accept: image/webp` returns `Content-Type: image/webp`, `Vary: Accept-Encoding, Accept`, and matching `Content-Length === body.length` (`< 30 KB`). | **Handled Safely** |
| 3 | `GET /api/big` with `Accept-Encoding: br` returns `Content-Encoding: br`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, and CSP without `jsdelivr`/`fonts.googleapis`. | **Handled Safely** |
| 4 | `scripts/backup-encrypted.js` writes a single `.db.enc` file that decrypts via `shared/crypto-box.js` to a valid `SQLite format 3` header; temporary plaintext snapshot is deleted in `finally`. | **Handled Safely** |
| 5 | `GET /admin/api/dashboard` with a current-month member and attendance record reports `1` in both `memberSeries` and current Jalali `chart.months`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - All 16 pure-Node test suites (`api-coalescing`, `wellness`, `account-provisioning`, `coach-invites`, `persistent-login`, `port-routing`, `production-hardening`, `google-auth`, `member-details`, `auth-grid-and-otp`, `academy-migration`, `dojo-care-features`, `security-storage-performance`, `pentest-exhaustive`, `academy`, `requirements-26`) and the audit smoke checks passed.
