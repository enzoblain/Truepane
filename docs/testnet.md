# Testnet evidence

The wallet contract on Stellar testnet, 2026-12-25.

**The signatures are generated.** A script signed the expected text with a throwaway P-256 key; no browser dialog was opened. These transactions show what the contract accepts and refuses, not what Chrome displays. The accounts are throwaway and hold only testnet XLM.

| What | Value |
|---|---|
| Wallet | [`CBJW3GXLDSHEBPCTX536E2O53WIEWE5KBVVO37B6R2U2FYWNWKPFTDAE`](https://stellar.expert/explorer/testnet/contract/CBJW3GXLDSHEBPCTX536E2O53WIEWE5KBVVO37B6R2U2FYWNWKPFTDAE) |
| Code hash | `4d13bbe9c4be7805805865becf880eef773fba79630a00ded59afdb4d65448d3`, built with soroban-sdk 28.0.0 and Stellar CLI 28.1.0 |
| Network | Protocol 30: contracts built with SDK 28 run there |
| Token | Testnet XLM, [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC), shown as `XLM` |
| Delays | Contact 60 seconds, recovery 1 day |

## Transactions

| Call | Dialog text signed | Result |
|---|---|---|
| Create the wallet | — | [Success](https://stellar.expert/explorer/testnet/tx/f6f8a933a4cc8c72840da746d161776d01c79858151e75c45ba31df8a1d4cc7e) |
| Add the contact Karim | `Add contact Karim`, his address, `0.00 XXX` | [Success](https://stellar.expert/explorer/testnet/tx/9a719fe6c50f31280af6027258a023b27d0eb98fddccaa095dd617f9b43681f3) |
| Pay 1.2345 XLM to an unknown address | The address in two halves, `1.2345 XLM` | [Success](https://stellar.expert/explorer/testnet/tx/e6a1389e5dbf31c4b4c97cc11198d2d1948d4c142212e115d21751fc4079d9e2) |
| Pay 5 XLM to Karim | `Karim`, `5.00 XLM` | [Success](https://stellar.expert/explorer/testnet/tx/94eb016025fb8e4ecdf4b0fd16d342ead3f960f8290f1109475fbae3c9b05cf3), 4.7 million instructions |
| Pay 500 XLM to an unknown address | **A lie:** `Karim`, `5.00 XLM` | [Failed](https://stellar.expert/explorer/testnet/tx/64ce857f5666fce4cd3efb2bb9718bfa9e0779fab9d6d197a9b921ec6fe01b92), `WrongPayee` (47) |
| Pay 500 XLM to Karim | **A lie:** `Karim`, `5.00 XLM` | [Failed](https://stellar.expert/explorer/testnet/tx/6a99aca310b09511a2dc05fb237899b67547d2b5c17ddad77f9ad25c05ca3fb7), `WrongAmount` (48) |

## Where a lie is refused

Both lies already fail in simulation, once the signature is attached, so an ordinary client never sends them. To record the refusal on chain, each was sent without heeding that simulation:

1. Simulate the call without a signature to get its authorization entry.
2. Sign that entry with an honest text and simulate again. This gives the resources `__check_auth` needs.
3. Replace the honest signature with the lying one, keep those resources, and send.

The network then includes the transaction and marks it failed. The transaction result says only that the call was refused (`Error(Auth, InvalidAction)`); the contract's own error code is in the diagnostic events returned by the RPC's `getTransaction`.
