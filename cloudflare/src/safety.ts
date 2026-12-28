// Port of safety.py: fail closed. Live YouTube writes need both
// DRY_RUN=false and YOUTUBE_WRITE_APPROVAL=I_APPROVE.
export interface SafetyEnv {
  DRY_RUN?: string;
  YOUTUBE_WRITE_APPROVAL?: string;
}

export function isDryRun(env: SafetyEnv): boolean {
  return (env.DRY_RUN ?? "true").trim().toLowerCase() !== "false";
}

export function requireWriteApproval(env: SafetyEnv, dryRun = true): void {
  if (dryRun) return;
  if (isDryRun(env) || (env.YOUTUBE_WRITE_APPROVAL ?? "").trim() !== "I_APPROVE") {
    throw new Error(
      "YouTube changes blocked: set DRY_RUN=false and " +
        "YOUTUBE_WRITE_APPROVAL=I_APPROVE after reviewing a preview.",
    );
  }
}
