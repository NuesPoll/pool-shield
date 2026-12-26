"use strict";

const crypto = require("node:crypto");

class BillingInputError extends Error {
  constructor(message) { super(message); this.name = "BillingInputError"; }
}

function requiredString(value, name, max = 256) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new BillingInputError(name + " is invalid.");
  }
  return value.trim();
}

function isSolanaSignature(value) {
  if (typeof value !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value)) return false;
  let decoded = 0n;
  for (const character of value) {
    const digit = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(character);
    if (digit < 0) return false;
    decoded = decoded * 58n + BigInt(digit);
  }
  const hex = decoded === 0n ? "" : decoded.toString(16).padStart(Math.ceil(decoded.toString(16).length / 2) * 2, "0");
  const bodyBytes = hex ? Buffer.from(hex, "hex").length : 0;
  const leadingZeroBytes = (value.match(/^1*/) || [""])[0].length;
  return leadingZeroBytes + bodyBytes === 64;
}

function atomicAmount(value, name) {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,29}$/.test(value)) {
    throw new BillingInputError(name + " must be a positive integer string in atomic units.");
  }
  return BigInt(value);
}

/**
 * Validate a server-fetched, finalized Solana token transfer against an invoice.
 * This function does not fetch RPC data and must never trust browser-supplied
 * transaction claims. The caller must obtain transfer data from a trusted RPC
 * and independently verify the transaction's mint, recipient and commitment.
 */
function verifyUsdcPayment(invoice, transfer, options = {}) {
  if (!invoice || !transfer || typeof invoice !== "object" || typeof transfer !== "object") {
    throw new BillingInputError("Invoice and verified transfer observations are required.");
  }
  const invoiceId = requiredString(invoice.id, "invoice.id");
  const signature = requiredString(transfer.signature, "transfer.signature", 100);
  if (!isSolanaSignature(signature)) {
    throw new BillingInputError("Transaction signature format is invalid.");
  }
  if (transfer.commitment !== "finalized") {
    throw new BillingInputError("Payment transaction is not finalized.");
  }
  if (transfer.success !== true) {
    throw new BillingInputError("Payment transaction did not succeed.");
  }
  if (invoice.status !== "pending") {
    throw new BillingInputError("Invoice is not payable.");
  }
  const now = options.now === undefined ? Date.now() : options.now;
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(invoice.expiresAt)) {
    throw new BillingInputError("Invoice expiry and verification time must be safe integer timestamps.");
  }
  if (now > invoice.expiresAt) throw new BillingInputError("Invoice has expired.");

  const expectedNetwork = requiredString(invoice.network, "invoice.network");
  const expectedMint = requiredString(invoice.mint, "invoice.mint", 64);
  const expectedRecipient = requiredString(invoice.recipient, "invoice.recipient", 64);
  if (requiredString(transfer.network, "transfer.network") !== expectedNetwork) {
    throw new BillingInputError("Payment network does not match invoice.");
  }
  if (requiredString(transfer.mint, "transfer.mint", 64) !== expectedMint) {
    throw new BillingInputError("Payment token mint does not match invoice.");
  }
  if (requiredString(transfer.recipient, "transfer.recipient", 64) !== expectedRecipient) {
    throw new BillingInputError("Payment recipient does not match invoice.");
  }
  if (atomicAmount(transfer.amountAtomic, "transfer.amountAtomic") !== atomicAmount(invoice.amountAtomic, "invoice.amountAtomic")) {
    throw new BillingInputError("Payment amount does not exactly match invoice.");
  }
  const seen = options.seenSignatures;
  if (seen && typeof seen.has === "function" && seen.has(signature)) {
    throw new BillingInputError("Transaction signature has already been credited.");
  }
  return Object.freeze({
    invoiceId,
    signature,
    network: expectedNetwork,
    mint: expectedMint,
    recipient: expectedRecipient,
    amountAtomic: invoice.amountAtomic,
    verifiedAt: now,
    verificationStatus: "verified_finalized"
  });
}

/**
 * Build a balanced journal entry using integer minor/atomic units.
 * Posting arrays are copied and frozen; persistence and append-only enforcement
 * belong to the database-backed repository layer.
 */
function createJournalEntry(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.postings) || input.postings.length < 2) {
    throw new BillingInputError("A journal entry requires at least two postings.");
  }
  const idempotencyKey = requiredString(input.idempotencyKey, "idempotencyKey", 200);
  const reference = requiredString(input.reference, "reference", 200);
  const currency = requiredString(input.currency, "currency", 12).toUpperCase();
  const createdAt = input.createdAt === undefined ? Date.now() : input.createdAt;
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) throw new BillingInputError("createdAt is invalid.");

  let debits = 0n, credits = 0n;
  const postings = input.postings.map((posting, index) => {
    if (!posting || typeof posting !== "object") throw new BillingInputError("Posting " + index + " is invalid.");
    const account = requiredString(posting.account, "posting.account", 100);
    const side = posting.side;
    if (side !== "debit" && side !== "credit") throw new BillingInputError("Posting side must be debit or credit.");
    const amount = atomicAmount(posting.amount, "posting.amount");
    if (side === "debit") debits += amount; else credits += amount;
    return Object.freeze({ account, side, amount: amount.toString() });
  });
  if (debits !== credits) throw new BillingInputError("Journal entry is not balanced.");
  return Object.freeze({
    idempotencyKey,
    reference,
    currency,
    createdAt,
    postings: Object.freeze(postings),
    totalDebits: debits.toString(),
    totalCredits: credits.toString()
  });
}

/**
 * Generic raw-body HMAC verifier for providers whose documented webhook scheme
 * is HMAC-SHA256 over the exact raw request bytes. Provider adapters must map
 * their documented signature format into this function; never parse/re-encode
 * JSON before signature verification.
 */
function verifyHmacWebhook(rawBody, signatureHex, secret, options = {}) {
  if (!Buffer.isBuffer(rawBody)) throw new BillingInputError("Webhook raw body must be a Buffer.");
  if (rawBody.length > (options.maxBodyBytes || 1024 * 1024)) throw new BillingInputError("Webhook body is too large.");
  if (typeof secret !== "string" || secret.length < 32) throw new BillingInputError("Webhook signing secret is missing or too short.");
  const supplied = typeof signatureHex === "string" ? signatureHex.replace(/^sha256=/i, "") : "";
  if (!/^[a-f0-9]{64}$/i.test(supplied)) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  const received = Buffer.from(supplied, "hex");
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

module.exports = { BillingInputError, verifyUsdcPayment, createJournalEntry, verifyHmacWebhook, isSolanaSignature };
