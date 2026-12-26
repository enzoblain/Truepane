/** Encodes what the contracts read, for the web app and the scripts. */

/**
 * @typedef {import("@stellar/stellar-sdk/xdr").ScVal} ScVal
 * @typedef {import("./dialog.mjs").Site} Site
 */

/**
 * Returns the encoders, made with the caller's own copy of the SDK: this folder
 * imports no package.
 *
 * @param {Pick<typeof import("@stellar/stellar-sdk/base"), "Address" | "nativeToScVal">} sdk
 */
export function contractValues({ Address, nativeToScVal }) {
  /** @param {string} value */
  const address = (value) => Address.fromString(value).toScVal();
  /** @param {string} value */
  const text = (value) => nativeToScVal(value, { type: "string" });
  /** @param {Uint8Array} value */
  const bytes = (value) => nativeToScVal(value, { type: "bytes" });
  /** @param {number | bigint} value */
  const u32 = (value) => nativeToScVal(value, { type: "u32" });
  /** @param {number | bigint | string} value */
  const u64 = (value) => nativeToScVal(value, { type: "u64" });
  /** @param {bigint} value */
  const i128 = (value) => nativeToScVal(value, { type: "i128" });

  /**
   * A contract struct: a map whose keys are symbols. The host wants them in
   * alphabetical order, and `nativeToScVal` sorts them.
   *
   * @param {Record<string, ScVal>} members
   */
  const struct = (members) =>
    nativeToScVal(members, {
      type: Object.fromEntries(
        Object.keys(members).map((key) => [key, ["symbol", null]]),
      ),
    });

  /**
   * A signed dialog in the form `__check_auth` reads.
   *
   * @param {object} assertion
   * @param {Uint8Array} assertion.authenticatorData
   * @param {Uint8Array} assertion.clientDataJSON
   * @param {Uint8Array} assertion.signature `r || s`, with a low `s`
   */
  const signatureValue = ({ authenticatorData, clientDataJSON, signature }) =>
    struct({
      authenticator_data: bytes(authenticatorData),
      client_data_json: bytes(clientDataJSON),
      signature: bytes(signature),
    });

  /**
   * Arguments of the wallet's constructor, in order.
   *
   * @param {object} wallet
   * @param {Uint8Array} wallet.owner public key, an uncompressed P-256 point
   * @param {Site} wallet.site
   * @param {{ address: string, currency: string }[]} wallet.tokens
   * @param {string} wallet.recovery address
   * @param {number} wallet.contactDelay seconds
   * @param {number} wallet.recoveryDelay seconds
   */
  const walletArgs = (wallet) => [
    bytes(wallet.owner),
    struct({
      icon: text(wallet.site.icon),
      origin: text(wallet.site.origin),
      rp_id: text(wallet.site.rpId),
    }),
    nativeToScVal(
      wallet.tokens.map((token) =>
        struct({
          address: address(token.address),
          currency: text(token.currency),
        }),
      ),
    ),
    address(wallet.recovery),
    u64(wallet.contactDelay),
    u64(wallet.recoveryDelay),
  ];

  return {
    address,
    text,
    bytes,
    u32,
    u64,
    i128,
    struct,
    signatureValue,
    walletArgs,
  };
}
