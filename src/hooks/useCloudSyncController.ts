import { Dispatch, MutableRefObject, SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CloudSyncMeta,
  getCloudSyncMeta,
  signInWithGoogleForSync,
  signOutFirebaseUser,
  subscribeFirebaseUser,
  syncFullWorkspaceWithCloud,
} from '../services/firebaseClient';
import { QuizProject } from '../types/quiz';
import { triggerHaptic } from '../utils/haptics';

interface UseCloudSyncControllerOptions {
  isLoaded: boolean;
  projectRef: MutableRefObject<QuizProject>;
  hasLocalMutationRef: MutableRefObject<boolean>;
  switchToProject: (
    nextProjectRaw: QuizProject,
    options?: {
      goToSlidesTab?: boolean;
      notice?: string | null;
      markMutated?: boolean;
      skipFlushCurrent?: boolean;
    }
  ) => Promise<void>;
  setVaultRefreshTrigger: Dispatch<SetStateAction<number>>;
  setAiNotice: Dispatch<SetStateAction<string | null>>;
}

export function useCloudSyncController({
  isLoaded,
  projectRef,
  hasLocalMutationRef,
  switchToProject,
  setVaultRefreshTrigger,
  setAiNotice,
}: UseCloudSyncControllerOptions) {
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [cloudSyncMeta, setCloudSyncMeta] = useState<CloudSyncMeta | null>(() =>
    getCloudSyncMeta()
  );
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const lastSyncedUidRef = useRef<string | null>(null);

  const runCloudWorkspaceSync = useCallback(
    async (showStatusNotice = false) => {
      setIsCloudSyncing(true);
      setCloudSyncError(null);
      try {
        const result = await syncFullWorkspaceWithCloud(projectRef.current);
        const nextMeta = getCloudSyncMeta();
        setCloudSyncMeta(nextMeta);
        setVaultRefreshTrigger((n) => n + 1);
        window.dispatchEvent(new Event('quizpro-cloud-synced'));

        const current = projectRef.current;
        const currentIsUntouchedDefault =
          current.id === 'default-shorts-project' &&
          (current.updatedAt || 0) === 0 &&
          !hasLocalMutationRef.current;

        if (result.workspace.updatedActiveProject && !hasLocalMutationRef.current) {
          await switchToProject(result.workspace.updatedActiveProject, {
            skipFlushCurrent: true,
            markMutated: false,
          });
        } else if (currentIsUntouchedDefault && result.workspace.newestCloudProject) {
          await switchToProject(result.workspace.newestCloudProject, {
            skipFlushCurrent: true,
            markMutated: false,
          });
        }

        if (showStatusNotice) {
          const totalPulled =
            result.bank.pulled +
            result.workspace.projectsPulled +
            result.workspace.presetsPulled;
          const emailLabel = nextMeta?.lastSyncedEmail || '';
          setAiNotice(
            totalPulled > 0
              ? `تمت مزامنة الإيميل (${emailLabel}) واسترجاع ${result.workspace.projectsPulled} مشاريع و ${result.bank.pulled} أسئلة و ${result.workspace.presetsPulled} ستايل ☁️✓`
              : `حسابك (${emailLabel}) متصل ومتزامن بالكامل مع السحابة ☁️✓`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر إتمام المزامنة السحابية.';
        setCloudSyncError(msg);
      } finally {
        setIsCloudSyncing(false);
      }
    },
    [hasLocalMutationRef, projectRef, setAiNotice, setVaultRefreshTrigger, switchToProject]
  );

  const handleCloudSignIn = useCallback(async () => {
    if (isCloudSyncing) return;
    triggerHaptic('medium');
    setIsCloudSyncing(true);
    setCloudSyncError(null);
    try {
      const user = await signInWithGoogleForSync();
      setCloudUser(user);
      lastSyncedUidRef.current = user.uid;
      await runCloudWorkspaceSync(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تسجيل الدخول بحساب Google.';
      setCloudSyncError(msg);
      setIsCloudSyncing(false);
    }
  }, [isCloudSyncing, runCloudWorkspaceSync]);

  const handleCloudSignOut = useCallback(async () => {
    setCloudSyncError(null);
    lastSyncedUidRef.current = null;
    await signOutFirebaseUser();
    setCloudUser(null);
    setAiNotice('تم تسجيل الخروج من الحساب السحابي. مشاريعك المحلية ما زالت محفوظة على الجهاز.');
  }, [setAiNotice]);

  useEffect(() => {
    return subscribeFirebaseUser((user) => {
      setCloudUser(user);
      if (!user) {
        lastSyncedUidRef.current = null;
      }
    });
  }, []);

  useEffect(() => {
    if (!isLoaded || !cloudUser) return;
    if (lastSyncedUidRef.current === cloudUser.uid) return;
    lastSyncedUidRef.current = cloudUser.uid;
    void runCloudWorkspaceSync(true);
  }, [isLoaded, cloudUser, runCloudWorkspaceSync]);

  return {
    cloudUser,
    isCloudSyncing,
    cloudSyncMeta,
    cloudSyncError,
    runCloudWorkspaceSync,
    handleCloudSignIn,
    handleCloudSignOut,
  };
}
