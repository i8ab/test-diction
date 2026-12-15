# Release runbook: auth-hardening checkpoint

Scope: the private checkpoint `9b7fbdf` (equivalent single commit on upstream main:
`215a03b`, tree-identical). Target: Vercel project `test-diction`, team `i8ab`,
domain `test-diction.vercel.app`, Git repo `i8ab/test-diction`, production branch `main`.

Nothing in this runbook has been executed. No production setting, data or branch has
been changed.

## 1. What the evidence shows, and what it does not

**Code evidence (verified).** Upstream `1365f2a9` has no `api/session.js`. Its client
signs in with the account code against the accounts payload from `/api/jsonbin`, and
accounts in Supabase are keyed by `code`. The new checkpoint's `api/session.js`
refuses an account without `passwordHash` with `recovery_required`, and it refuses a
password equal to the account code outright.

**Not verified.** I have not read production account data, and I am not going to.
Whether real accounts already carry a `passwordHash`, a linked Google identity, or
neither is unknown until the owner runs the readiness check in section 5. Do not
assume every account is affected, and do not assume none are. The check answers it
with counts only.

What is certain: any account that has neither a password nor a linked identity cannot
sign in after the cutover until an admin issues a one-time password.

## 2. Production prerequisites (Vercel, Settings then Environment Variables)

Present today: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `UPSTASH_REDIS_REST_URL`,
`UPSTASH_REDIS_REST_TOKEN`, `GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_ID`,
`ALLOWED_ORIGINS`, `CRON_SECRET`, `VAPID_*`, `AI_AGENT_URL`, `AI_AGENT_SECRET`,
`REDIS_URL`.

Missing and required by this checkpoint:

| Name | Scope | Why | If missing |
| --- | --- | --- | --- |
| `SESSION_SECRET` | Production (and Preview if previews will be used) | Signs session cookies; `lib/session.js` needs at least 16 characters | `/api/session` answers 503 `sessions_not_configured` and nobody can sign in |
| `ACCOUNT_ID_HMAC_SECRET` | Production | HMAC key for publicIds. Must not use a public framework prefix (`PUBLIC_`, `VITE_`), because Vercel refuses to store those as secrets | publicIds fall back to `SESSION_SECRET`, so rotating it changes every publicId and breaks stored admin reset targets |

Generate both on your own machine, never in chat:

```
openssl rand -base64 48
```

Run it twice, use one value per variable, and paste each into the Vercel dashboard.
Once set, do not change them: rotating `SESSION_SECRET` signs everyone out, and
changing `ACCOUNT_ID_HMAC_SECRET` changes every publicId. A dedicated HMAC key also means rotating `SESSION_SECRET` signs people out without touching publicIds. `PUBLIC_ID_SECRET` is still honoured as a legacy name, and `SESSION_SECRET` is the last resort.

`ALLOWED_ORIGINS` must contain the exact host that serves the app, or the same-origin
guard rejects requests. It is currently Production-only.

## 3. Preflight before cutover

The first check needs no secrets at all: in the Vercel dashboard, confirm every name in
section 2 exists and that `SESSION_SECRET` and `ACCOUNT_ID_HMAC_SECRET` are Production
scope and Secret type. Nothing is copied out of the dashboard.

The script is an optional second check for a machine that already holds the values. It
reads them from the environment, so export them in your own shell, never on a command
line that lands in shell history and never pasted into a chat or a commit:

```
node scripts/release/preflight.mjs test-diction.vercel.app
```

It prints presence, length and consistency only, never a value.

Exit code 1 means a finding would break sign-in after deploy. The script never prints
a secret value; it reports presence, length and consistency only. It is covered by
`tests/releasePreflight.test.js` (9 tests).

## 4. Cutover sequence

1. Add `SESSION_SECRET` and `ACCOUNT_ID_HMAC_SECRET` to Production, both as Secret
   type. They are inert for the current build, so this step changes nothing for users.
2. Run the preflight above and get a pass.
3. **Preview gate, before any push.** A branch push builds a Preview, and this
   project's Preview scope carries the production `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY`, `UPSTASH_REDIS_REST_*` and Google ids, so an unsuppressed
   preview runs against live data. Set Settings, Build and Deployment, Ignored Build Step
   to "Only build production", then confirm on the deployments list that a push produces
   a canceled build rather than a running preview. Do not push until that is confirmed.
   Running a preview against production data is not an acceptable fallback.
4. Push the checkpoint to a branch, review the diff, then merge to `main`.
4. Production deploy starts automatically from `main`.
5. Only after you have authorized the release, verify in this order:
   - `curl -s -o /dev/null -w '%{http_code}' https://test-diction.vercel.app/api/session`
     must be 401, not 503. 503 means `SESSION_SECRET` did not reach the deployment.
   - Sign in with a test account that has a password.
   - Open Settings, Admin Panel, and create one throwaway account, then sign in with
     the temporary password it shows.
6. If step 5 fails, roll back (section 6) before doing anything else.

## 5. Accounts with no usable factor, and the bootstrap problem

Two paths, and only these two:

- **A linked Google identity.** Signing in with Google works when the account's
  `socialId` matches that Google identity. Facebook sign-in is retired in this release
  (`410`), so a Facebook binding is **not** a factor, and the stored `socialId` records
  no provider. An unlabelled social id is therefore counted as unknown, not usable.
- **Admin reset.** Settings, Admin Panel, Accounts, reset. One-time password, shown
  once, and every session that account had is signed out. Verified in the browser
  harness against synthetic accounts.

A stored password only counts as usable if it is not the account code. The new server
refuses a password equal to the code outright, so a hash that happens to hold the code
is reported separately and not counted.

A code-based self-service claim was considered and rejected: old codes may have been
exposed, so they must never authorize claiming an account or setting its password, not
even once. Do not add one.

### The bootstrap problem, stated plainly

The admin reset endpoint ships **with this release**. Before the cutover, production
has no way to set a password, so a pre-cutover reset is not possible. If no admin has a
usable factor when the new build goes live, nobody can sign in to run the first reset,
and the only way back is a rollback.

That is a maintenance-window decision, and there are two safe ways through it:

1. **Seed one admin password first (recommended, deterministic).**

   ```
   read -rs ADMIN_PW && export ADMIN_PW
   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
   node scripts/release/seed-admin-password.mjs --code <your-admin-code> --apply
   ```

   It hashes the password with the same scrypt routine the server uses, writes
   `passwordHash` and `passwordSetAt` to that one account row, prints neither the code
   nor the password, and refuses a password equal to the code. The current build
   ignores `passwordHash`, so nothing changes for users until the cutover. Without
   `--apply` it only reports what it would do. Covered by tests that prove the seeded
   hash verifies and that the plaintext never appears in the row.

   **This is the only step in the whole runbook that writes to production data, so it
   needs, every time:** the owner's explicit approval for that one account, a fresh
   backup of the row (export that single row from the dashboard before running it),
   the single target named up front, and the rollback in hand, which is restoring that
   exported row. Do not batch it, and do not run it without `--apply` first.
2. **Confirm a Google-bound admin, if the data agrees.** The SQL above shows whether
   an admin has `authProvider = 'google'`. Only that bucket is definitely compatible
   with the new match. A successful Google sign-in on the current build is a lead, not
   proof, because the current build does not match identities the same way.

Either way, `adminsWithoutUsableFactor` must be zero before you start.

### Readiness check, counts only

**Smallest supported route: run one read-only query in the Supabase dashboard.**
Project, SQL Editor, paste this, Run. It returns a single row of counts and reads
nothing into a file, so no account row ever leaves the database:

```sql
with a as (
  select
    coalesce(data->>'role','')          as role,
    coalesce(data->>'status','')        as status,
    coalesce(nullif(data->>'passwordHash',''),'') as hash,
    coalesce(nullif(data->>'socialId',''),'')     as social,
    coalesce(data->>'authProvider','')  as provider
  from public.accounts
)
select
  count(*)                                                                      as total,
  count(*) filter (where hash like 'scrypt$%')                                   as current_hash,
  count(*) filter (where hash <> '' and hash not like 'scrypt$%')                as legacy_or_unknown_hash,
  count(*) filter (where hash = '')                                              as no_hash,
  count(*) filter (where provider = 'google' and social <> '')                   as google_linked,
  count(*) filter (where provider = '' and social <> '')                         as social_provider_unknown,
  count(*) filter (where provider = 'facebook')                                  as social_facebook,
  count(*) filter (where hash = '' and social = '')                              as no_factor,
  count(*) filter (where role = 'admin')                                         as admins,
  count(*) filter (where role = 'admin'
                   and hash = ''
                   and not (provider = 'google' and social <> ''))               as admins_without_usable_factor,
  count(*) filter (where status = 'blocked')                                     as blocked
from a;
```

Read the buckets conservatively:

- `current_hash` is the only format the new server verifies natively.
- `legacy_or_unknown_hash` is a stored verifier in an older format. The server can
  still verify and upgrade it on a correct sign-in, but SQL cannot tell whether the
  password behind it is the account code, which the new server refuses. Treat it as
  unknown, not as usable.
- `google_linked` is the only bucket that is definitely a working factor, because the
  new sign-in match requires `socialId` equal to the Google subject and `authProvider`
  absent or `google`.
- `social_provider_unknown` is compatible only if that id came from Google. An old
  Google sign-in on the current build is a lead, not proof: the current build's
  matching rule is not the same code path, so it does not establish which id was
  stored. Prefer the counts.

Supabase also documents a read-only query endpoint that runs as
`supabase_read_only_user` (`POST /v1/projects/{ref}/database/query/read-only`), if you
would rather script it than use the editor.

Alternative without touching the database directly, if you already have a JSON export:

```
node scripts/release/account-readiness.mjs --from-file accounts.json
```

`accounts.json` is whatever you already have from Supabase for the accounts table: an
array of `{code, data}` rows, flat account objects, or an object wrapping an `accounts`
array. Output is counts only: total, usable password, password equal to the code,
unreadable hash, Google-linked, social id with no provider, no factor at all, admins,
admins without a usable factor, blocked. It prints no code, username, name, publicId,
password or hash, and it writes nothing. `--json` returns the same counts as an object.
A test feeds it synthetic codes and hashes and asserts none of them appear in any
output.

`--url "$SUPABASE_URL"` with `SUPABASE_SERVICE_ROLE_KEY` issues one GET if you would
rather query directly; pointing it at production is your call.

### Recovery process

1. Run the readiness check and keep the counts.
2. If `adminsWithoutUsableFactor` is above zero, do the bootstrap in the section above
   before anything else.
3. Choose your own channel for handing over one-time passwords. Nothing in this repo
   sends messages.
4. Reset in small batches from Admin Panel, Accounts. Each reset signs that account's
   sessions out.
5. Tell each user the one-time password and that they can change it in My account.
6. Re-run the check and watch the number fall.

## 6. Rollback

- **Fast path:** Vercel, Deployments, open the previous production deployment
  (`1365f2a9`, Ready) and promote it. Instant, no rebuild.
- **Data compatibility, caveated:** this checkpoint only adds fields (`passwordHash`,
  `passwordSetAt`, `passwordResetAt`) and a session `ep` claim, and the old build ignores
  them while account rows keep their `code`. So a revert is expected to leave sign-in
  working as it did before, but that is an expectation, not a guarantee: confirm it on a
  test account after any revert rather than assuming it.
- **Security caveat:** rolling back restores code-as-password, which is the weakness
  this checkpoint removes. Treat rollback as temporary.
- **Branch previews:** a rolled-back production does not remove preview deployments;
  delete the review branch if one exists.

## 7. Next actions

**Owner, smallest step:** run the readiness check on data you already have and send
back the counts. Nothing to redact:

```
node scripts/release/account-readiness.mjs --from-file accounts.json --json
```

**Then, in order:**

1. Bootstrap one admin (section 5) if `adminsWithoutUsableFactor` is above zero.
2. Add `SESSION_SECRET` and `ACCOUNT_ID_HMAC_SECRET` to Vercel Production, both as Secret type.
3. Run the preflight and get a pass.
4. Push the checkpoint to a branch, review, merge to `main`.
5. Verify `GET /api/session` answers 401 rather than 503, sign in, and create one
   throwaway account end to end.
6. Work through the resets in section 5.

**Still open:** who pushes (owner `git push`, or the GitHub web editor one file at a
time for 58 files; the cloud browser has no faithful bulk route), and whether Preview
is isolated from production data at all.
