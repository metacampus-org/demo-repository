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

Click "Txn Wizard" → "Application Call" → Select "Create" for On Complete

### Step 2: Paste Base64 Programs

**Approval Program (base64):**
```
I3ByYWdtYSB2ZXJzaW9uIDYKdHhuIEFwcGxpY2F0aW9uSUQKaW50IDAKPT0KYm56IG1haW5fbDEwCnR4bmEgQXBwbGljYXRpb25BcmdzIDAKYnl0ZSAiY3JlYXRlX2JhZGdlX3JlcXVlc3QiCj09CmJueiBtYWluX2w5CnR4bmEgQXBwbGljYXRpb25BcmdzIDAKYnl0ZSAiYXBwcm92ZV9iYWRnZV9yZXF1ZXN0Igo9PQpibnogbWFpbl9sOAp0eG5hIEFwcGxpY2F0aW9uQXJncyAwCmJ5dGUgImNyZWF0ZV9tZXRhX2JhZGdlIgo9PQpibnogbWFpbl9sNwp0eG5hIEFwcGxpY2F0aW9uQXJncyAwCmJ5dGUgInZlcmlmeV9iYWRnZSIKPT0KYm56IG1haW5fbDYKZXJyCm1haW5fbDY6CnR4biBOdW1BcHBBcmdzCmludCAyCj09CmFzc2VydAppbnQgMQpyZXR1cm4KbWFpbl9sNzoKdHhuIFNlbmRlcgpnbG9iYWwgQ3JlYXRvckFkZHJlc3MKPT0KYXNzZXJ0CnR4biBOdW1BcHBBcmdzCmludCAyCj09CmFzc2VydApieXRlICJiYWRnZV9kYXRhIgp0eG5hIEFwcGxpY2F0aW9uQXJncyAxCmNvbmNhdAp0eG5hIEFwcGxpY2F0aW9uQXJncyAxCmFwcF9nbG9iYWxfcHV0CmJ5dGUgInRpbWVzdGFtcCIKdHhuYSBBcHBsaWNhdGlvbkFyZ3MgMQpjb25jYXQKZ2xvYmFsIExhdGVzdFRpbWVzdGFtcAphcHBfZ2xvYmFsX3B1dApieXRlICJ0b3RhbF9iYWRnZXMiCmJ5dGUgInRvdGFsX2JhZGdlcyIKYXBwX2dsb2JhbF9nZXQKaW50IDEKKwphcHBfZ2xvYmFsX3B1dAppbnQgMQpyZXR1cm4KbWFpbl9sODoKdHhuIFNlbmRlcgpnbG9iYWwgQ3JlYXRvckFkZHJlc3MKPT0KYXNzZXJ0CnR4biBOdW1BcHBBcmdzCmludCAyCj09CmFzc2VydApieXRlICJhcHByb3ZlZCIKdHhuYSBBcHBsaWNhdGlvbkFyZ3MgMQpjb25jYXQKYnl0ZSAiYXBwcm92ZWQiCmFwcF9nbG9iYWxfcHV0CmJ5dGUgImFwcHJvdmVkX2F0Igp0eG5hIEFwcGxpY2F0aW9uQXJncyAxCmNvbmNhdApnbG9iYWwgTGF0ZXN0VGltZXN0YW1wCmFwcF9nbG9iYWxfcHV0CmludCAxCnJldHVybgptYWluX2w5Ogp0eG4gTnVtQXBwQXJncwppbnQgMgo9PQphc3NlcnQKYnl0ZSAiYmFkZ2VfcmVxdWVzdCIKdHhuYSBBcHBsaWNhdGlvbkFyZ3MgMQpjb25jYXQKdHhuYSBBcHBsaWNhdGlvbkFyZ3MgMQphcHBfZ2xvYmFsX3B1dApieXRlICJ0aW1lc3RhbXAiCnR4bmEgQXBwbGljYXRpb25BcmdzIDEKY29uY2F0Cmdsb2JhbCBMYXRlc3RUaW1lc3RhbXAKYXBwX2dsb2JhbF9wdXQKYnl0ZSAidG90YWxfcmVxdWVzdHMiCmJ5dGUgInRvdGFsX3JlcXVlc3RzIgphcHBfZ2xvYmFsX2dldAppbnQgMQorCmFwcF9nbG9iYWxfcHV0CmludCAxCnJldHVybgptYWluX2wxMDoKYnl0ZSAiY29udHJhY3RfdmVyc2lvbiIKYnl0ZSAiMi4wIgphcHBfZ2xvYmFsX3B1dApieXRlICJ0b3RhbF9iYWRnZXMiCmludCAwCmFwcF9nbG9iYWxfcHV0CmJ5dGUgInRvdGFsX3JlcXVlc3RzIgppbnQgMAphcHBfZ2xvYmFsX3B1dAppbnQgMQpyZXR1cm4K
```

**Clear Program (base64):**
```
I3ByYWdtYSB2ZXJzaW9uIDYKaW50IDEKcmV0dXJuCg==
```

This is the TEAL v6 *source* program, base64-encoded, and it matches `source.clear` in `docs/metacampus-badge.arc32.json`. Do not paste compiled bytecode, and do not prefix this value with other base64 (a previous typo, `BoEBQw==`, would make Lora reject or miscompile the clear program).


### Step 3: Set State Schema

**IMPORTANT - Use these exact values:**
- **Global Byte Slices**: 10
- **Global Integers**: 10
- **Local Byte Slices**: 0
- **Local Integers**: 0

Create is a NoOp application call with application id 0. There is no ABI. Arg 0 is the method name (`create_badge_request`, `approve_badge_request`, `create_meta_badge`, or `verify_badge`) and arg 1 is an id. `total_badges` and `total_requests` already use two global integers. `create_badge_request`, `create_meta_badge`, and `approve_badge_request` also `app_global_put` uint keys (`timestamp` concatenated with arg 1, and `approved_at` concatenated with arg 1), so the global integer budget is 10. The program does not use local state. The same schema is in `docs/metacampus-badge.arc32.json`. Do not commit an application id.

A metaBADGE is a course object. `create_meta_badge` stores it as the `badge_data` value, the bytes written under the `badge_data` + id key. The object is `course`: `slo` is the student learning outcome (string) and `curriculum_id` is a string. The call stays two raw args, so this is not a new ABI method and it does not change the global schema (10 byte slices, 10 integers) or local schema (0 and 0).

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
