type ActiveAttemptSubmitter = () => Promise<boolean>;

let activeSubmitter: ActiveAttemptSubmitter | null = null;

export function registerActiveAttemptSubmitter(submitter: ActiveAttemptSubmitter): () => void {
  activeSubmitter = submitter;
  return () => {
    if (activeSubmitter === submitter) activeSubmitter = null;
  };
}

export async function submitActiveAttempt(): Promise<boolean> {
  if (!activeSubmitter) return false;
  return activeSubmitter();
}
