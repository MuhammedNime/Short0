import { Dispatch, MutableRefObject, SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import type { YoutubePublishKit } from '../services/aiClient';
import {
  YouTubeChannelInfo,
  YouTubePlaylistItem,
  YouTubePrivacyStatus,
  connectYouTubeWithPopup,
  disconnectYouTubeSession,
  fetchMyYouTubePlaylists,
  initYouTubeAuthListener,
} from '../services/youtubeClient';
import { QuizProject } from '../types/quiz';

export function buildDefaultPublishKit(proj: QuizProject): YoutubePublishKit {
  const targetSlides = proj.slides;
  const firstQ = (targetSlides[0]?.question || 'تحدي المعلومات').trim();
  const shortQ = firstQ.length > 48 ? `${firstQ.slice(0, 48)}...` : firstQ;
  const isShorts = proj.template.aspectRatio !== '16:9';
  const hashtags = isShorts
    ? ['#Shorts', '#أسئلة', '#تحدي_المعلومات', '#اختبر_ذكاءك', '#ثقافة_عامة']
    : ['#أسئلة', '#تحدي_المعلومات', '#اختبر_ذكاءك', '#ثقافة_عامة'];
  const title = isShorts ? `${shortQ} #Shorts` : `تحدي الأسئلة: ${shortQ}`;
  const description = `هل تستطيع الإجابة على ${
    targetSlides.length > 1 ? `جميع الأسئلة (${targetSlides.length} أسئلة)` : 'هذا السؤال'
  } قبل انتهاء الوقت؟ ⏱️🔥\nاكتب نتيجتك في التعليقات ولا تنسَ الاشتراك في القناة!\n\n${hashtags.join(' ')}`;
  const tags = ['أسئلة', 'تحدي المعلومات', 'اختبر ذكاءك', 'شورتس', 'ثقافة عامة', 'مسابقات'];
  const pinnedComment =
    targetSlides.length > 1
      ? `كم إجابة صحيحة جبت من أصل ${targetSlides.length}؟ اكتب نتيجتك في التعليقات 👇🔥`
      : 'هل عرفت الإجابة الصحيحة قبل انتهاء المؤقت؟ اكتب نعم أو لا في التعليقات 👇🔥';

  return { title, description, hashtags, tags, pinnedComment };
}

export function useYouTubePublishing(
  project: QuizProject,
  projectRef: MutableRefObject<QuizProject>,
  setProject: Dispatch<SetStateAction<QuizProject>>,
  hasLocalMutationRef: MutableRefObject<boolean>
) {
  const [publishKit, setPublishKit] = useState<YoutubePublishKit>(() =>
    buildDefaultPublishKit(project)
  );
  const [tagsInput, setTagsInput] = useState(() =>
    buildDefaultPublishKit(project).tags.join('، ')
  );
  const editedProjectIdRef = useRef<string | null>(null);

  const [ytConnected, setYtConnected] = useState(false);
  const [ytChannel, setYtChannel] = useState<YouTubeChannelInfo | null>(null);
  const [ytEmail, setYtEmail] = useState<string | null>(null);
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePlaylistItem[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const [ytPrivacy, setYtPrivacy] = useState<YouTubePrivacyStatus>('private');
  const [ytUseSchedule, setYtUseSchedule] = useState(false);
  const [ytScheduleLocal, setYtScheduleLocal] = useState('');
  const [ytAutoPostComment, setYtAutoPostComment] = useState(true);
  const [isConnectingYt, setIsConnectingYt] = useState(false);
  const [ytAuthError, setYtAuthError] = useState('');

  useEffect(() => {
    return initYouTubeAuthListener((session) => {
      setYtConnected(session.connected);
      setYtChannel(session.channel);
      setYtEmail(session.email);
      if (session.connected && session.token) {
        void fetchMyYouTubePlaylists(session.token).then(setYtPlaylists);
      } else {
        setYtPlaylists([]);
        setSelectedPlaylistId('');
      }
    });
  }, []);

  const syncKitForLoadedProject = useCallback((loaded: QuizProject) => {
    if (loaded.publishKit) {
      editedProjectIdRef.current = loaded.id;
      setPublishKit({
        title: loaded.publishKit.title,
        description: loaded.publishKit.description,
        hashtags: [...loaded.publishKit.hashtags],
        tags: [...loaded.publishKit.tags],
        pinnedComment: loaded.publishKit.pinnedComment,
      });
      setTagsInput(loaded.publishKit.tags.join('، '));
    } else {
      editedProjectIdRef.current = null;
      const fallback = buildDefaultPublishKit(loaded);
      setPublishKit(fallback);
      setTagsInput(fallback.tags.join('، '));
    }
  }, []);

  useEffect(() => {
    if (editedProjectIdRef.current === project.id) return;
    if (project.publishKit) {
      syncKitForLoadedProject(project);
      return;
    }
    const fallback = buildDefaultPublishKit(project);
    setPublishKit(fallback);
    setTagsInput(fallback.tags.join('، '));
  }, [project.id, project.slides, project.template.aspectRatio, project.publishKit, syncKitForLoadedProject]);

  const handleUpdatePublishKit = useCallback(
    (updater: (prev: YoutubePublishKit) => YoutubePublishKit) => {
      const targetId = projectRef.current.id;
      editedProjectIdRef.current = targetId;
      hasLocalMutationRef.current = true;
      setPublishKit((prev) => {
        const next = updater(prev);
        setProject((proj) =>
          proj.id === targetId ? { ...proj, publishKit: next, updatedAt: Date.now() } : proj
        );
        return next;
      });
    },
    [hasLocalMutationRef, projectRef, setProject]
  );

  const handleUpdateTagsInput = useCallback(
    (val: string) => {
      const targetId = projectRef.current.id;
      editedProjectIdRef.current = targetId;
      hasLocalMutationRef.current = true;
      setTagsInput(val);
      const parsedTags = val
        .split(/[،,]/)
        .map((t) => t.trim())
        .filter(Boolean);
      setProject((proj) => {
        if (proj.id !== targetId) return proj;
        const baseKit = proj.publishKit ?? buildDefaultPublishKit(proj);
        return {
          ...proj,
          publishKit: { ...baseKit, tags: parsedTags },
          updatedAt: Date.now(),
        };
      });
    },
    [hasLocalMutationRef, projectRef, setProject]
  );

  const handleResetDefaultKit = useCallback(() => {
    const targetId = projectRef.current.id;
    editedProjectIdRef.current = null;
    hasLocalMutationRef.current = true;
    const fallback = buildDefaultPublishKit(projectRef.current);
    setPublishKit(fallback);
    setTagsInput(fallback.tags.join('، '));
    setProject((proj) =>
      proj.id === targetId ? { ...proj, publishKit: undefined, updatedAt: Date.now() } : proj
    );
  }, [hasLocalMutationRef, projectRef, setProject]);

  const handleConnectYouTube = useCallback(async () => {
    if (isConnectingYt) return;
    setIsConnectingYt(true);
    setYtAuthError('');
    try {
      const res = await connectYouTubeWithPopup();
      setYtConnected(true);
      setYtChannel(res.channel);
      setYtEmail(res.email);
      const pls = await fetchMyYouTubePlaylists(res.accessToken);
      setYtPlaylists(pls);
    } catch (err) {
      setYtAuthError(err instanceof Error ? err.message : 'تعذر ربط حساب Google / YouTube.');
    } finally {
      setIsConnectingYt(false);
    }
  }, [isConnectingYt]);

  const handleDisconnectYouTube = useCallback(async () => {
    setYtAuthError('');
    await disconnectYouTubeSession();
    setYtConnected(false);
    setYtChannel(null);
    setYtEmail(null);
    setYtPlaylists([]);
    setSelectedPlaylistId('');
  }, []);

  return {
    publishKit,
    tagsInput,
    ytConnected,
    ytChannel,
    ytEmail,
    ytPlaylists,
    selectedPlaylistId,
    setSelectedPlaylistId,
    ytPrivacy,
    setYtPrivacy,
    ytUseSchedule,
    setYtUseSchedule,
    ytScheduleLocal,
    setYtScheduleLocal,
    ytAutoPostComment,
    setYtAutoPostComment,
    isConnectingYt,
    ytAuthError,
    syncKitForLoadedProject,
    handleUpdatePublishKit,
    handleUpdateTagsInput,
    handleResetDefaultKit,
    handleConnectYouTube,
    handleDisconnectYouTube,
  };
}
