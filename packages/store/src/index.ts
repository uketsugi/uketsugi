/** The store package: every statement and the schema, behind core's Store port. */
export { openEmbeddedStore, type EmbeddedStore, type EmbeddedStoreOptions } from "./embedded.ts";
export { describeRecovery, type RecoveryPhase, type RecoveryProgress } from "./recovery.ts";
export { openServerStore, serverStoreName, StoreUnavailableError } from "./server-postgres.ts";
export { StoreNewerError } from "./migrations.ts";
export { StoreReleaseError } from "./release.ts";
export { erasedSubject } from "./erase.ts";
export { backupEmbeddedStore, restoreEmbeddedStore } from "./backup.ts";
export {
  BACKUPS_DIR,
  ENGINE_DIR,
  holdsEmbeddedStore,
  isUpgradeSnapshot,
  lockOwner,
  processRuns,
  StoreInUseError,
  StoreUnreadableError,
  upgradeSnapshotName,
  usable,
  writeSnapshot,
} from "./data-dir.ts";
export type { StoreExtension } from "./extension.ts";
