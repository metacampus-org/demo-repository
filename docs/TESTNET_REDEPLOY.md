# Redeploy the Badge Manager apps on TestNet

This guide is for deploying fresh **auth** and **badge** apps on Algorand **TestNet** and pointing the Badge Manager at them. You sign every transaction yourself. Nothing in this guide puts a key, mnemonic, or app secret in git.

## Why the old IDs show as deleted

The IDs in the old hackathon README (`733353488` auth, `733353489` badge) were never metaCAMPUS deployments. On TestNet both were created **and** deleted in the same round, 48365984 (2025-02-03 17:10 UTC). The transaction that did it was a single group transaction from an unrelated contract, app `730396810`. Their creator, `BKTWEJDSZAIYPF5AIJDSNRBH7WFHVNSE2FH42TYRNI3FD76OXTDF3QKAOQ`, is that contract's application address. Neither ID exists on MainNet. Nothing in this repo references them anymore, so the fix is to deploy new apps and set their IDs in env. No code changes are needed.

## Which app ID goes where

| App | Env var(s) | Read by |
|---|---|---|
| Auth / role app | `NEXT_PUBLIC_APP_ID` | `lib/algorand-client.ts` (wallet context, super-admin, approve-university, update-transcript, server auth) |
| Super admin | `NEXT_PUBLIC_SUPER_ADMIN_WALLET` = the address that **created** the auth app | `lib/auth-service.ts`, `lib/env-validation.ts` |
| Badge app | `NEXT_PUBLIC_BADGE_APP_ID` | `lib/app-ids.ts`, used by `lib/badge-service.ts` (university-admin and student pages), `lib/algorand.ts` (`/api/blockchain/verify-badge`) and `components/blockchain-debugger.tsx` |
| Badge app, legacy alias (optional) | `NEXT_PUBLIC_ALGORAND_APP_ID` | Read only when `NEXT_PUBLIC_BADGE_APP_ID` is unset. Badge app only; never set it to the auth app ID. |
| Transcript app (optional) | `NEXT_PUBLIC_TRANSCRIPT_APP_ID` | `lib/transcript-service.ts`. Leave this unset unless you deploy a separate transcript app. |

Put the values in `.env.local` for local runs, or in the Vercel project's env for hosted runs. **Never commit `.env.local`.** `NEXT_PUBLIC_*` values are compiled into the build, so restart `npm run dev`, or redeploy on Vercel, after you change them.

## Prerequisites

- A TestNet wallet you control. `public/deploy.html` connects with Pera Wallet set to TestNet. Lora also supports Pera, Defly, Lute, and a local KMD. The mC Wallet does not connect to Lora or `deploy.html`.
- TestNet ALGO in that wallet. About **1 ALGO** covers both app creates and their minimum-balance increase. Get it from the [TestNet dispenser](https://bank.testnet.algorand.network/) or the [Lora TestNet fund page](https://lora.algokit.io/testnet/fund).
- A clone of `demo-repository` on `master`, with `npm install` done.

The wallet that creates the auth app becomes the super admin. The badge app's mint (`create_meta_badge`) is creator-only, so create the badge app from the wallet that will issue badges for the demo campus. For a one-campus demo, that can be the same wallet.

## Step 1: Deploy the auth app

**Recommended: `deploy.html`.**

1. Run `npm run dev` and open `http://localhost:3000/deploy.html`, or open `public/deploy.html` from any static server.
2. Connect Pera with the wallet set to **TestNet**. The page checks your balance and needs at least 0.2 ALGO.
3. Click deploy and approve the single application-create transaction in Pera.
4. Copy the **Application ID** the page prints, and note the deployer address it shows.

**Alternative: Lora's transaction wizard.** Use this if `deploy.html` won't connect.

1. Open [Lora on TestNet](https://lora.algokit.io/testnet), connect the wallet that will be super admin, open the Txn Wizard and add an application **create** transaction (no App ID yet). Set On Complete to **NoOp**. Lora has no "Create" On Complete option; leaving the App ID empty is what makes it a create. **Opt In** also works for the auth app, because its approval program checks `ApplicationID == 0` first; it just opts the creator in as well.
2. Programs: paste the **compiled bytecode** from `docs/AUTH_CONTRACT_BASE64.txt` section A (`APPROVAL BYTECODE` and `CLEAR BYTECODE`). Section B in that file is base64-encoded **TEAL source**, not bytecode. Pasting section B into a program field fails with "program version 35 greater than max supported version", because Lora reads the leading `#` as a version byte. If your Lora version offers a TEAL upload that compiles for you, decode section B first and use the `.teal` files:
   ```bash
   echo '<APPROVAL PROGRAM line from section B>' | base64 -d > auth-approval.teal
   echo '<CLEAR PROGRAM line from section B>'    | base64 -d > auth-clear.teal
   ```
3. Schema: **1 global byte slice, 0 global ints, 0 local byte slices, 1 local int**. No args.
4. Sign, send and copy the new app ID. The sending address is the super admin.

Set:

```bash
NEXT_PUBLIC_APP_ID=<auth app id>
NEXT_PUBLIC_SUPER_ADMIN_WALLET=<deployer address>
```

## Step 2: Deploy the badge app

The badge contract is in `docs/metacampus-badge.arc32.json`. It uses TEAL v6 and a schema of 10 global byte slices, 10 global ints, and 0 local.

**Option A, Lora with the ARC-32 spec (easiest):**

1. Open [Lora on TestNet](https://lora.algokit.io/testnet) and connect your issuer wallet.
2. Go to **App Lab** and create an app interface from `docs/metacampus-badge.arc32.json`, then choose to deploy a new app. Use a bare create call; the contract's create branch sets `contract_version = 2.0` and zeroes the counters.
3. Approve the transaction in your wallet and copy the new app ID.

**Option B, the Lora transaction wizard:** follow `docs/BADGE_CONTRACT_DEPLOYMENT.md`, or use section A (compiled bytecode) of `docs/BADGE_CONTRACT_BASE64.txt`, with a schema of 10 global byte slices, 10 global ints and 0 local. As with the auth app, section B is TEAL source and fails if pasted as a program.

Set the badge ID:

```bash
NEXT_PUBLIC_BADGE_APP_ID=<badge app id>
```

`NEXT_PUBLIC_ALGORAND_APP_ID` is an optional legacy alias for the badge app, read only when `NEXT_PUBLIC_BADGE_APP_ID` is unset. Empty values and `0` count as unset, and there is no default ID: a missing auth or badge ID fails with an error naming the variable. See `.env.example`.

## Step 3: Register the issuer (auth app, not the badge app)

The badge app does not check the auth app, but the Badge Manager UI does. An issuer wallet needs `Role = 1` in the auth app's local state. Both steps are done in Lora. The university signup page is now a contact form with no wallet step, and `/super-admin` **cannot** assign the role to an issuer's address. Its on-chain approve path only runs for signups that carry a wallet address, and new signups never do, so walletless approvals there are recorded off-chain only.

> Both 3a and 3b target the **auth app** (`NEXT_PUBLIC_APP_ID`). The badge app has no opt-in or `assignUniversityRole` handler. If Lora shows **"invalid ApplicationArgs index 0"**, you used the badge app ID; redo the call with the auth app ID.

**3a. Issuer opts in (auth app).** In [Lora on TestNet](https://lora.algokit.io/testnet), connect the **issuer** wallet. Open the Txn Wizard and add an Application Call with:
- App ID: the **auth** app ID (`NEXT_PUBLIC_APP_ID`), not the badge app ID
- On Complete: **Opt In**
- No args

Sign and send. This sets the issuer's local `Role` to 0.

**3b. Super admin assigns the university role (auth app).** Connect the **super-admin** wallet, the one that created the auth app. Add an Application Call with:
- App ID: the **auth** app ID (`NEXT_PUBLIC_APP_ID`), not the badge app ID
- On Complete: **NoOp**
- Arg 1: the string `assignUniversityRole`, which is `YXNzaWduVW5pdmVyc2l0eVJvbGU=` if Lora asks for base64
- Arg 2: the issuer's 32-byte public key, not the 58-character address string, as base64. Get it with `node -e "const a=require('algosdk');console.log(Buffer.from(a.decodeAddress(process.argv[1]).publicKey).toString('base64'))" <ISSUER_ADDRESS>`, run from the repo after `npm install`.
- Accounts (foreign accounts): the issuer address

Sign and send. The contract rejects the call unless the sender is the auth app's creator. Then check `https://lora.algokit.io/testnet/account/<ISSUER_ADDRESS>`: under the auth app's local state, `Role` should be `1`.

## Step 4: Point the app at TestNet

If `.env.local` came from `.env.localnet.example`, switch these back to TestNet, or delete them, since the code defaults to TestNet:

```bash
NEXT_PUBLIC_NETWORK=testnet
NEXT_PUBLIC_ALGORAND_NETWORK=testnet
NEXT_PUBLIC_ALGOD_SERVER=https://testnet-api.algonode.cloud
NEXT_PUBLIC_INDEXER_SERVER=https://testnet-idx.algonode.cloud
```

Do not reuse the LocalNet token or `localhost` URLs against TestNet. Then restart: `npm run dev`. The super-admin page, the university-admin page, and the blockchain debugger should all show the new IDs.

## Step 5: Verify in Lora (both apps)

- `https://lora.algokit.io/testnet/application/<auth app id>`: should show **not deleted**, the creator should be your super-admin address, and local state should be 1 uint.
- `https://lora.algokit.io/testnet/application/<badge app id>`: should show **not deleted**, the creator should be your issuer address, and global state should include `contract_version = "2.0"`, `total_badges = 0`, and `total_requests = 0`.

Or check from a shell:

```bash
curl -s https://testnet-idx.algonode.cloud/v2/applications/<app id> | python3 -m json.tool | grep -E '"(deleted|creator|id)"'
```


## Badge app storage limit (current TestNet app)

For this sprint the demo keeps the existing TestNet badge app [777395328](https://lora.algokit.io/testnet/application/777395328) as it is. There are no contract changes.

The badge contract keeps everything in global state, and that runs out fast:

- **Slots are fixed at creation.** The app was created with 10 text (byte slice) slots and 10 number (uint) slots. Those counts can't be changed later; more room means a new app.
- **Each slot holds 128 bytes, key and value together.** A key can be at most 64 bytes.
- **Each request uses one text slot and one number slot.** `badge_request` + hash is a 61-byte key with a 48-byte value, and `timestamp` + hash is a 57-byte key with an 8-byte number. That's about 174 bytes per request.
- **Approvals use slots too.** `approve_badge_request` writes an `approved_at` + id number for each approval, and `create_meta_badge` would write a `badge_data` + id text slot.
- **Where it stands now:** with 4 requests on chain, the app uses 5 of 10 text slots (4 requests plus `contract_version`) and 6 of 10 number slots (4 timestamps plus `total_badges` and `total_requests`). About 4 more requests fill it, and fewer if approvals also land on chain. After that the contract refuses new writes.
- **On-chain Approve doesn't work in this version.** The `create_meta_badge` state key is about 310 bytes, well over the 64-byte limit, so that call would fail even if it were signed and sent. That's why the Badge Requests Queue approves in the app only and labels the row "Not yet approved on chain".

- **Known issue: no call-type check.** The approval program never reads `OnCompletion`, so an update or delete call that passes a method branch would be approved. Any account could then update or delete the app. This comes from reading the TEAL and hasn't been tested on chain. It's acceptable for a TestNet demo, and the redesign fixes it.

**Next sprint (planned, not built):** the contract moves to box storage, with one box per request keyed by its hash. The issued badge becomes a per-student ARC-3 or ARC-19 asset, and bulky evidence stays off chain, stored only as a hash. That needs a new deploy and new app IDs, so this guide will be updated then.

## LocalNet instead of TestNet

For a fully local chain funded by the LocalNet dispenser, with no faucet needed, use `npm run localnet:deploy` (see `localnet/README.md`). It deploys one auth app and one badge app per campus, and writes the IDs (never keys) to `localnet/.state.json`.
