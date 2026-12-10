/**
 * Compatibility facade for the physical-bag batch claim engine.
 *
 * The canonical implementation lives in `./claims.js`; this module re-exports
 * it under the bag-oriented name and adds a few long-hand aliases so callers
 * that name the operation "bag matching" or "bag claim verification" resolve
 * to the same, single implementation.
 */
export * from "./claims.js";

export {
  resolveBagClaims as matchBagsToClaims,
  resolveBagClaims as resolveBagBatch,
  resolveBagClaims as claimBagBatch,
  verifyClaimRecords as verifyBagClaimRecords,
  verifyClaimRecords as checkClaimRecords,
  assertClaimRecords as assertBagClaimRecords,
  claimBasisRecords as bagClaimBasisRecords
} from "./claims.js";

export { CLAIM_STATUS as BAG_CLAIM_STATUS } from "./claims.js";
