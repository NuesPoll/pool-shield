"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { verifyUsdcPayment, createJournalEntry, verifyHmacWebhook, BillingInputError, isSolanaSignature } = require("../lib/billing/ledger");

const invoice = {
  id: "inv_2026_0001",
  status: "pending",
  network: "solana-mainnet",
  mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  recipient: "PoolShieldTreasury111111111111111111111111",
  amountAtomic: "2500000",
  expiresAt: 2000000000000
};
const transfer = {
  signature: "1".repeat(64),
  commitment: "finalized",
  success: true,
  network: "solana-mainnet",
  mint: invoice.mint,
  recipient: invoice.recipient,
  amountAtomic: "2500000"
};
let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  process.stdout.write("PASS " + name + "\n");
}

try {
  test("accepts an exact finalized USDC payment observation", () => {
    const result = verifyUsdcPayment(invoice, transfer, { now: 1900000000000 });
    assert.equal(result.invoiceId, invoice.id);
    assert.equal(result.amountAtomic, "2500000");
    assert.equal(result.verificationStatus, "verified_finalized");
  });

  test("rejects unfinalized, failed, expired and already-paid invoices", () => {
    assert.throws(() => verifyUsdcPayment(invoice, { ...transfer, commitment: "confirmed" }, { now: 1900000000000 }), BillingInputError);
    assert.throws(() => verifyUsdcPayment(invoice, { ...transfer, success: false }, { now: 1900000000000 }), BillingInputError);
    assert.throws(() => verifyUsdcPayment(invoice, transfer, { now: 2000000000001 }), /expired/);
    assert.throws(() => verifyUsdcPayment({ ...invoice, status: "paid" }, transfer, { now: 1900000000000 }), /not payable/);
  });

  test("rejects mismatched network, mint, recipient and amount", () => {
    for (const patch of [
      { network: "solana-devnet" },
      { mint: "DifferentMint111111111111111111111111111111" },
      { recipient: "DifferentRecipient111111111111111111111111" },
      { amountAtomic: "2499999" }
    ]) assert.throws(() => verifyUsdcPayment(invoice, { ...transfer, ...patch }, { now: 1900000000000 }), BillingInputError);
  });

  test("rejects reused transaction signatures and malformed signatures", () => {
    assert.throws(() => verifyUsdcPayment(invoice, transfer, { now: 1900000000000, seenSignatures: new Set([transfer.signature]) }), /already been credited/);
    assert.throws(() => verifyUsdcPayment(invoice, { ...transfer, signature: "not-a-signature" }, { now: 1900000000000 }), /signature format/);
    assert.equal(isSolanaSignature("1".repeat(64)), true);
    assert.equal(isSolanaSignature("5".repeat(87)), true, "an 87-character base58 string can encode a valid 64-byte signature");
    assert.equal(isSolanaSignature("1".repeat(65)), false, "a 65-byte decoded signature must be rejected");
    assert.equal(isSolanaSignature("1".repeat(63)), false);
  });

  test("journal entries balance exactly using integer units", () => {
    const entry = createJournalEntry({
      idempotencyKey: "provider-event:evt_001",
      reference: "invoice:inv_001",
      currency: "USDC",
      createdAt: 1900000000000,
      postings: [
        { account: "cash_clearing", side: "debit", amount: "2500000" },
        { account: "platform_revenue", side: "credit", amount: "2500000" }
      ]
    });
    assert.equal(entry.totalDebits, "2500000");
    assert.equal(entry.totalCredits, "2500000");
    assert.ok(Object.isFrozen(entry));
    assert.ok(Object.isFrozen(entry.postings));
  });

  test("rejects unbalanced journals, zero/decimal amounts and invalid sides", () => {
    const base = { idempotencyKey: "key", reference: "ref", currency: "USD", postings: [
      { account: "cash", side: "debit", amount: "100" },
      { account: "revenue", side: "credit", amount: "99" }
    ] };
    assert.throws(() => createJournalEntry(base), /not balanced/);
    for (const amount of ["0", "-1", "1.25", "01", 100]) {
      assert.throws(() => createJournalEntry({ ...base, postings: [
        { account: "cash", side: "debit", amount },
        { account: "revenue", side: "credit", amount }
      ] }), BillingInputError);
    }
    assert.throws(() => createJournalEntry({ ...base, postings: [
      { account: "cash", side: "withdraw", amount: "100" },
      { account: "revenue", side: "credit", amount: "100" }
    ] }), /side/);
  });

  test("verifies exact raw-body HMAC using constant-time comparison", () => {
    const secret = "test-secret-that-is-long-enough-for-hmac";
    const body = Buffer.from('{"id":"evt_1","type":"payment.succeeded"}');
    const signature = crypto.createHmac("sha256", secret).update(body).digest("hex");
    assert.equal(verifyHmacWebhook(body, signature, secret), true);
    assert.equal(verifyHmacWebhook(body, "0".repeat(64), secret), false);
    assert.equal(verifyHmacWebhook(Buffer.from("{}"), signature, secret), false);
    assert.throws(() => verifyHmacWebhook("not-buffer", signature, secret), BillingInputError);
  });

  process.stdout.write("\\n" + passed + " billing ledger tests passed.\\n");
} catch (error) {
  process.stderr.write(error.stack + "\\n");
  process.exitCode = 1;
}
