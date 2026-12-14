"use client";

import { useConvexAuth, useConvexConnectionState } from "convex/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { hasStoredConvexSession } from "@/lib/convex-auth-storage";

const REJECT_GRACE_MS = 1500;
const BOOT_TIMEOUT_MS = 9000;
const INACTIVE_STAGE = { active: false, grace: false, timeout: false };

function subscribe(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

export function useAuthBoot() {
  const { isAuthenticated, isLoading, isRefreshing } = useConvexAuth();
  const connection = useConvexConnectionState();
  const hasStoredSession = useSyncExternalStore(subscribe, hasStoredConvexSession, () => false);
  const waitingForSession = hasStoredSession && !isAuthenticated;
  const [stage, setStage] = useState(INACTIVE_STAGE);

  useEffect(() => {
    if (!waitingForSession) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a espera terminou e o marco anterior não pode vazar para a próxima sessão
      setStage((current) => (current.active ? INACTIVE_STAGE : current));
      return;
    }
    setStage({ active: true, grace: false, timeout: false });
    const timers = [
      window.setTimeout(() => setStage((current) => (current.active ? { ...current, grace: true } : current)), REJECT_GRACE_MS),
      window.setTimeout(() => setStage((current) => (current.active ? { ...current, timeout: true } : current)), BOOT_TIMEOUT_MS),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [waitingForSession]);

  const waitingConfirmed = waitingForSession && stage.active;
  const needsRecovery = waitingConfirmed && (stage.timeout || (!isLoading && stage.grace));
  const holdForSession = waitingForSession && !needsRecovery;

  return { isAuthenticated, isLoading, isRefreshing, connection, hasStoredSession, waitingForSession, needsRecovery, holdForSession };
}
