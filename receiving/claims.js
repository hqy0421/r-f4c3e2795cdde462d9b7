/**
 * Receiving-side entry point for the batch bag-claim engine.
 *
 * Canonical implementation: ../intake/claims.js
 */
export * from "../intake/claims.js";

export {
  resolveBagClaims as receiveBagClaims,
  resolveBagClaims as matchReceivingBags,
  assertUniqueClaim as assertReceivingClaim,
  verifyClaimRecords as verifyReceivingClaims,
  assertClaimRecords as assertReceivingClaimRecords
} from "../intake/claims.js";
