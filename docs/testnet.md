# Testnet evidence

The wallet contract on Stellar testnet, 2026-12-25.

**The signatures are generated.** A script signed the expected text with a throwaway P-256 key; no browser dialog was opened. These transactions show what the contract accepts and refuses, not what Chrome displays. The accounts are throwaway and hold only testnet XLM.

| What | Value |
|---|---|
| Wallet | [`CCH7SCD5IJGQQH5LLYCTV4Z5HVYEWWMPE4N72UO6ZYMNY3YRSN6W277X`](https://stellar.expert/explorer/testnet/contract/CCH7SCD5IJGQQH5LLYCTV4Z5HVYEWWMPE4N72UO6ZYMNY3YRSN6W277X), still holding 993.7655 XLM on 2026-12-25 |
| Second wallet, for a finished recovery | [`CBNPUA5RSGMHDSNXBONYQUGYJXEKBMLLV5KHYN7C3A6Z2ODSBN27ZCIA`](https://stellar.expert/explorer/testnet/contract/CBNPUA5RSGMHDSNXBONYQUGYJXEKBMLLV5KHYN7C3A6Z2ODSBN27ZCIA), now empty |
| Code hash | `e687408efe6cc6d1733159acbb8b8251f763256ae676e5dccd554dfe5ff3bcba`, built with soroban-sdk 28.0.0 and Stellar CLI 28.1.0 |
| Network | Protocol 30: contracts built with SDK 28 run there |
| Token | Testnet XLM, [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC), shown as `XLM` |
| Delays | Contact 60 seconds, recovery 120 seconds, short for this test |

## Transactions

In this order, on the first wallet:

| Call | Dialog text signed | Result |
|---|---|---|
| Create the wallet | — | [Success](https://stellar.expert/explorer/testnet/tx/05f3aea19e41f4d75cd846210e3ff5b55ebd056dad08637f789b55854381ab4d) |
| Add the contact Karim | `Add contact Karim`, his address, `0.00 XXX` | [Success](https://stellar.expert/explorer/testnet/tx/5815a1fa29fd312b5472d8744e7a47b82a5bbe9e6db50694b07d4d0310facce2) |
| Remove him | `Remove contact Karim`, his address, `0.00 XXX` | [Success](https://stellar.expert/explorer/testnet/tx/e97a5c7c536cb0a79172c2d57bd3496fbf484b948e30e97b2e3abe6882ab2857) |
| Add him with an approval **kept** from before the first addition | `Add contact Karim`, his address, `0.00 XXX` | [Failed](https://stellar.expert/explorer/testnet/tx/6491cb377b39f09a8df9372b59e929004e262d0ab1cb3441360ff6de1c2929ed), `StaleRevision` (115) |
| Add him with a new approval | `Add contact Karim`, his address, `0.00 XXX` | [Success](https://stellar.expert/explorer/testnet/tx/4e36ea59af434ab88f379d98e8a1d6614d1b80464f5dc788df57866fcd96c940) |
| Pay 1.2345 XLM to an unknown address | The address in two halves, `1.2345 XLM` | [Success](https://stellar.expert/explorer/testnet/tx/790e0f208b28aebb8d7c5473c2f264fe0037502873e169b94ab9bbd0b6ffa512) |
| Pay 5 XLM to Karim | `Karim`, `5.00 XLM` | [Success](https://stellar.expert/explorer/testnet/tx/64861046c6cbcbebcfa7d896648320a0333e597e99ae6ac630e12edafe8ef75f), 4.7 million instructions |
| Pay 500 XLM to an unknown address | **A lie:** `Karim`, `5.00 XLM` | [Failed](https://stellar.expert/explorer/testnet/tx/5abf1abcd41f6c1257e43eb8c88af956c0595da982d0a6d9313575de25e9affa), `WrongPayee` (147) |
| Pay 500 XLM to Karim | **A lie:** `Karim`, `5.00 XLM` | [Failed](https://stellar.expert/explorer/testnet/tx/11188c57d9c6cab74ed374e3b60546fe62512a8784a2f257339feb086d64ff9e), `WrongAmount` (148) |
| Start a recovery | — | [Success](https://stellar.expert/explorer/testnet/tx/e5dd5a0e59a4ed4bb5c8b7f131c820b210fa292f53d266cd2c31d3fe3e6a78b1) |
| The owner cancels it | `Cancel recovery 2026-12-25`, the destination, `0.00 XXX` | [Success](https://stellar.expert/explorer/testnet/tx/e7b9ec53fbc4845e63ed174c01e730c9c7523ed443097f16919f742572e4ff1f) |

On the second wallet:

| Call | Result |
|---|---|
| Create the wallet | [Success](https://stellar.expert/explorer/testnet/tx/5f5c0aa1b0a2cda5311592cb415b4ef11b7dac26d10b6f49a9a19a35c174e3e9) |
| Start a recovery | [Success](https://stellar.expert/explorer/testnet/tx/ce0a197cba4e76a13940e2959b1f21690d19a4b06fa16e00ea58e03dec04a9db) |
| Finish it before the delay | Refused in simulation, `RecoveryNotReady` (121); not sent |
| Finish it after the delay | [Success](https://stellar.expert/explorer/testnet/tx/91867b266dfc502cecf09f357b3de448ea43983179feb87215a252c374bc02db) |

The recovery address is an ordinary account that signs its own calls, so only the cancellation needs a dialog.

## Where a lie is refused

Both lies already fail in simulation, once the signature is attached, so an ordinary client never sends them. To record the refusal on chain, each was sent without heeding that simulation:

1. Simulate the call without a signature to get its authorization entry.
2. Sign that entry with an honest text and simulate again. This gives the resources `__check_auth` needs.
3. Replace the honest signature with the lying one, keep those resources, and send.

The network then includes the transaction and marks it failed. The transaction result says only that the call was refused (`Error(Auth, InvalidAction)`); the contract's own error code is in the diagnostic events returned by the RPC's `getTransaction`.

The kept approval was sent the same way, with the resources of a simulation made while it was still valid.
