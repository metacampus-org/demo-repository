# Badge Management Contract Deployment Guide

## Contract Details

**Purpose**: Manages student badges and academic credentials on Algorand blockchain

**Features**:
- Create badge requests
- Approve badge requests (admin only)
- Mint/create badges
- Verify badges

## Deployment via Lora

### Step 1: Go to Lora Txn Wizard
https://lora.algokit.io/testnet

Click "Txn Wizard" and add an application **create** transaction (leave the App ID empty). Set On Complete to **NoOp**. Lora has no "Create" On Complete option; the empty App ID is what makes it a create.

### Step 2: Paste the compiled programs

These are **compiled bytecode** (base64), which is what Lora's program fields expect. Do not paste the base64 *TEAL source* from `docs/BADGE_CONTRACT_BASE64.txt` section B (it starts with `I3ByYWdtYS`): Lora reads the leading `#` as version 35 and fails with "program version 35 greater than max supported version".

**Approval Program (compiled bytecode, base64):**
```
BiADAQIAJgQMdG90YWxfYmFkZ2VzDnRvdGFsX3JlcXVlc3RzCXRpbWVzdGFtcAhhcHByb3ZlZDEYJBJAAPU2GgCAFGNyZWF0ZV9iYWRnZV9yZXF1ZXN0EkAArDYaAIAVYXBwcm92ZV9iYWRnZV9yZXF1ZXN0EkAAZjYaAIARY3JlYXRlX21ldGFfYmFkZ2USQAAdNhoAgAx2ZXJpZnlfYmFkZ2USQAABADEbIxJEIkMxADIJEkQxGyMSRIAKYmFkZ2VfZGF0YTYaAVA2GgFnKjYaAVAyB2coKGQiCGciQzEAMgkSRDEbIxJEKzYaAVArZ4ALYXBwcm92ZWRfYXQ2GgFQMgdnIkMxGyMSRIANYmFkZ2VfcmVxdWVzdDYaAVA2GgFnKjYaAVAyB2cpKWQiCGciQ4AQY29udHJhY3RfdmVyc2lvboADMi4wZygkZykkZyJD
```

**Clear Program (compiled bytecode, base64):**
```
BoEBQw==
```

This is the TEAL v6 *source* program, base64-encoded, and it matches `source.clear` in `docs/metacampus-badge.arc32.json`. Do not paste compiled bytecode, and do not prefix this value with other base64 (a previous typo, `BoEBQw==`, would make Lora reject or miscompile the clear program).


### Step 3: Set State Schema

**IMPORTANT - Use these exact values:**
- **Global Byte Slices**: 10
- **Global Integers**: 10
- **Local Byte Slices**: 0
- **Local Integers**: 0

Create is a NoOp application call with application id 0. There is no ABI. Arg 0 is the method name (`create_badge_request`, `approve_badge_request`, `create_meta_badge`, or `verify_badge`) and arg 1 is an id. `total_badges` and `total_requests` already use two global integers. `create_badge_request`, `create_meta_badge`, and `approve_badge_request` also `app_global_put` uint keys (`timestamp` concatenated with arg 1, and `approved_at` concatenated with arg 1), so the global integer budget is 10. The program does not use local state. The same schema is in `docs/metacampus-badge.arc32.json`. Do not commit an application id.

A metaBADGE is a course object. `create_meta_badge` stores it as the `badge_data` value, the bytes written under the `badge_data` + id key. The object is `course`: `slo` is the student learning outcome (string) and `curriculum_id` is a string. The call stays two raw args, so this is not a new ABI method and it does not change the global schema (10 byte slices, 10 integers) or local schema (0 and 0). It does use one of the 10 global byte slices per badge, and its key is currently over the 64-byte limit, so on-chain `create_meta_badge` fails in this version. See "Badge app storage limit" in `docs/TESTNET_REDEPLOY.md`.

### Step 4: Deploy

1. Click "Build Transaction"
2. Connect a wallet that Lora supports, or deploy with `algokit goal` and a KMD account instead (mC Wallet does not connect to Lora)
3. Approve the transaction
4. Wait ~10 seconds
5. **Copy the Application ID**

### Step 5: Update Environment

Add to `.env.local`:
```bash
NEXT_PUBLIC_BADGE_APP_ID=
```

## After deployment

Copy the new application id from hosted Lora into `.env.local` as `NEXT_PUBLIC_BADGE_APP_ID`. Do not commit that id. This repo does not run an Algod node. Confirm the app at `https://lora.algokit.io/testnet/application/<APP_ID>` (LocalNet: `https://lora.algokit.io/localnet/application/<APP_ID>`, with LocalNet running and selected in Lora, or via `algokit explore`).

---

**Ready to deploy?** Follow the steps above!
