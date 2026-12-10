/**
 * Distribution-side bag-claim basis helpers.
 *
 * The claim matching engine lives in ../intake/claims.js; the release reader
 * in ./receipt.js already invokes assertClaimRecords on manifest.claims.
 * This facade gives packaging/release callers one stable import surface.
 */
export * from "../intake/claims.js";

export { receiveRelease, receiptSummary } from "./receipt.js";
