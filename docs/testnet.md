# Testnet evidence

The wallet contract on Stellar testnet, 2026-12-25.

**The signatures are generated.** A script signed the expected text with a throwaway P-256 key; no browser dialog was opened. These transactions show what the contract accepts and refuses, not what Chrome displays. The accounts are throwaway and hold only testnet XLM.

| What | Value |
|---|---|
| Wallet | [`CC44FUM77C63NDHV6UFFVA7QPRUJ7QYHCTSPVQR3KTPG4MS7RLT4QJ6Z`](https://stellar.expert/explorer/testnet/contract/CC44FUM77C63NDHV6UFFVA7QPRUJ7QYHCTSPVQR3KTPG4MS7RLT4QJ6Z) |
| Code hash | `ae31df52d876235f082172b066bad5edb1f426725470aa48fbac22f99118118f`, built with soroban-sdk 28.0.0 and Stellar CLI 28.1.0 |
| Network | Protocol 30: contracts built with SDK 28 run there |
| Token | Testnet XLM, [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC), shown as `XLM` |
| Delays | Contact 60 seconds, recovery 120 seconds, short for this test |

## Transactions

| Call | Dialog text signed | Result |
|---|---|---|
| Create the wallet | — | [Success](https://stellar.expert/explorer/testnet/tx/33b561da7faf195f423432f3d3430e4290b82d79694df3c4e3090b570509bfb1) |
| Add the contact Karim | `Add contact Karim`, his address, `0.00 XXX` | [Success](https://stellar.expert/explorer/testnet/tx/b97c67c35c150a4b39024d85f1cad51f5f6508eb4cdc4969626d3282da531907) |
| Pay 1.2345 XLM to an unknown address | The address in two halves, `1.2345 XLM` | [Success](https://stellar.expert/explorer/testnet/tx/07ed0b988de3b0310a904f82e84fa8631eedbd571d9d313b267113efebf57b58) |
| Pay 5 XLM to Karim | `Karim`, `5.00 XLM` | [Success](https://stellar.expert/explorer/testnet/tx/ba3db4c5782cb2573164b7ebf06688b5da41f7be2f199bdcf6cda4eaeea809fb), 4.7 million instructions |
| Pay 500 XLM to an unknown address | **A lie:** `Karim`, `5.00 XLM` | [Failed](https://stellar.expert/explorer/testnet/tx/8b6c54a0efcfd2b3a1ff8f202895866d30d03c37ae9d7fadb27d1083a0668e5a), `WrongPayee` (147) |
| Pay 500 XLM to Karim | **A lie:** `Karim`, `5.00 XLM` | [Failed](https://stellar.expert/explorer/testnet/tx/a70934eaf7aaa363e090070cbbdf540a6439d81a26ec2172f2d4990048e439f3), `WrongAmount` (148) |

Recovery, on the same wallet afterwards. The recovery address is an ordinary account that signs its own calls, so only the cancellation needs a dialog.

| Call | Dialog text signed | Result |
|---|---|---|
| Start a recovery | — | [Success](https://stellar.expert/explorer/testnet/tx/b060d0a3f225d0f8aee6655c1e0b5449e2a021cba41edf72ba281062ed104b01) |
| The owner cancels it | `Cancel recovery 2026-12-25`, the destination, `0.00 XXX` | [Success](https://stellar.expert/explorer/testnet/tx/8c1fe84c0316f3ebd5e0bb50dd7eac8298f0caee137013152891f04b358b476c) |
| Start another one | — | [Success](https://stellar.expert/explorer/testnet/tx/46c6988e7293f8eb3683427dde52f86e131727a294014502a508577abfb44b68) |
| Finish it before the delay | — | Refused in simulation, `RecoveryNotReady` (121); not sent |
| Finish it after the delay | — | [Success](https://stellar.expert/explorer/testnet/tx/fbc0f1f596990e020a08de985a05a87ea7716a0e5ce329e36317d449d3168870): the wallet is now empty |

## Where a lie is refused

Both lies already fail in simulation, once the signature is attached, so an ordinary client never sends them. To record the refusal on chain, each was sent without heeding that simulation:

1. Simulate the call without a signature to get its authorization entry.
2. Sign that entry with an honest text and simulate again. This gives the resources `__check_auth` needs.
3. Replace the honest signature with the lying one, keep those resources, and send.

The network then includes the transaction and marks it failed. The transaction result says only that the call was refused (`Error(Auth, InvalidAction)`); the contract's own error code is in the diagnostic events returned by the RPC's `getTransaction`.
