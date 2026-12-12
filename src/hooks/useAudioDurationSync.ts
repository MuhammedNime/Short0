import { Dispatch, SetStateAction, useEffect, useRef } from 'react';
import { soundEngine } from '../audio/soundEngine';
import { QuizProject } from '../types/quiz';

const AUDIO_SLOT_NAMES = [
  'questionEnter',
  'optionEnter',
  'countdownTick',
  'suspense',
  'correctReveal',
  'slideTransition',
  'narrativeBeat',
  'explanationReveal',
  'endCardEnter',
  'bgMusic',
] as const;

export function useAudioDurationSync(
  isLoaded: boolean,
  project: QuizProject,
  setProject: Dispatch<SetStateAction<QuizProject>>
) {
  const audioSyncSigRef = useRef('');

  useEffect(() => {
    audioSyncSigRef.current = '';
  }, [project.id]);

  useEffect(() => {
    if (!isLoaded) return;
    const targetProjectId = project.id;
    const urls: string[] = [];

    if (project.template.introHookAudio?.dataUrl) {
      urls.push(
        `h:${project.template.introHookAudio.dataUrl.slice(0, 32)}:${project.template.introHookAudio.dataUrl.length}`
      );
    }
    if (project.template.endCardAudio?.dataUrl) {
      urls.push(
        `e:${project.template.endCardAudio.dataUrl.slice(0, 32)}:${project.template.endCardAudio.dataUrl.length}`
      );
    }
    if (project.template.midEngagementAudio?.dataUrl) {
      urls.push(
        `me:${project.template.midEngagementAudio.dataUrl.slice(0, 32)}:${project.template.midEngagementAudio.dataUrl.length}`
      );
    }
    AUDIO_SLOT_NAMES.forEach((slot) => {
      const cfg = project.audio[slot];
      if (cfg?.sourceType === 'custom' && cfg.customDataUrl) {
        urls.push(`a:${slot}:${cfg.customDataUrl.slice(0, 32)}:${cfg.customDataUrl.length}`);
      }
    });
    if (project.audio.ambient?.sourceType === 'custom' && project.audio.ambient.customDataUrl) {
      urls.push(
        `amb:${project.audio.ambient.customDataUrl.slice(0, 32)}:${project.audio.ambient.customDataUrl.length}`
      );
    }
    project.slides.forEach((s, si) => {
      if (s.voiceover?.question?.dataUrl) {
        urls.push(`q${si}:${s.voiceover.question.dataUrl.slice(0, 32)}:${s.voiceover.question.dataUrl.length}`);
      }
      if (s.voiceover?.answer?.dataUrl) {
        urls.push(`an${si}:${s.voiceover.answer.dataUrl.slice(0, 32)}:${s.voiceover.answer.dataUrl.length}`);
      }
      if (s.voiceover?.explanation?.dataUrl) {
        urls.push(
          `ex${si}:${s.voiceover.explanation.dataUrl.slice(0, 32)}:${s.voiceover.explanation.dataUrl.length}`
        );
      }
      if (s.voiceover?.engagement?.dataUrl) {
        urls.push(
          `eng${si}:${s.voiceover.engagement.dataUrl.slice(0, 32)}:${s.voiceover.engagement.dataUrl.length}`
        );
      }
      s.voiceover?.options?.forEach((o, oi) => {
        if (o?.dataUrl) {
          urls.push(`o${si}_${oi}:${o.dataUrl.slice(0, 32)}:${o.dataUrl.length}`);
        }
      });
    });

    if (urls.length === 0) {
      audioSyncSigRef.current = '';
      return;
    }

    const sig = `${targetProjectId}|${urls.join('|')}`;
    if (audioSyncSigRef.current === sig) return;
    audioSyncSigRef.current = sig;

    let cancelled = false;
    const decodeCtx =
      typeof OfflineAudioContext !== 'undefined'
        ? new OfflineAudioContext(1, 1, 48000)
        : undefined;

    void soundEngine
      .syncProjectAudioDurations(project.slides, project.audio, project.template, decodeCtx)
      .then((synced) => {
        if (cancelled) return;
        setProject((prev) => {
          if (prev.id !== targetProjectId) return prev;
          let changed = false;
          const nextSlides = prev.slides.map((s, idx) => {
            const ss = synced.slides[idx];
            if (!s.voiceover || !ss?.voiceover) return s;
            const qChanged =
              s.voiceover.question?.dataUrl &&
              ss.voiceover.question &&
              Math.abs((s.voiceover.question.duration || 0) - ss.voiceover.question.duration) > 0.02;
            const ansChanged =
              s.voiceover.answer?.dataUrl &&
              ss.voiceover.answer &&
              Math.abs((s.voiceover.answer.duration || 0) - ss.voiceover.answer.duration) > 0.02;
            const expChanged =
              s.voiceover.explanation?.dataUrl &&
              ss.voiceover.explanation &&
              Math.abs((s.voiceover.explanation.duration || 0) - ss.voiceover.explanation.duration) > 0.02;
            const engChanged =
              s.voiceover.engagement?.dataUrl &&
              ss.voiceover.engagement &&
              Math.abs((s.voiceover.engagement.duration || 0) - ss.voiceover.engagement.duration) > 0.02;
            const optsChanged = Boolean(
              s.voiceover.options?.some(
                (o, oi) =>
                  o?.dataUrl &&
                  ss.voiceover?.options?.[oi] &&
                  Math.abs((o.duration || 0) - ss.voiceover.options[oi]!.duration) > 0.02
              )
            );
            if (!qChanged && !ansChanged && !expChanged && !engChanged && !optsChanged) return s;
            changed = true;
            return { ...s, voiceover: ss.voiceover };
          });

          const nextAudio = { ...prev.audio };
          AUDIO_SLOT_NAMES.forEach((slot) => {
            const pCfg = prev.audio[slot];
            const sCfg = synced.audio[slot];
            if (
              pCfg?.sourceType === 'custom' &&
              pCfg.customDataUrl &&
              sCfg?.duration &&
              Math.abs((pCfg.duration ?? 0) - sCfg.duration) > 0.02
            ) {
              changed = true;
              nextAudio[slot] = { ...pCfg, duration: sCfg.duration };
            }
          });

          let nextTemplate = prev.template;
          if (
            prev.template.introHookAudio?.dataUrl &&
            synced.template.introHookAudio &&
            Math.abs((prev.template.introHookAudio.duration || 0) - synced.template.introHookAudio.duration) >
              0.02
          ) {
            changed = true;
            nextTemplate = { ...nextTemplate, introHookAudio: synced.template.introHookAudio };
          }
          if (
            prev.template.endCardAudio?.dataUrl &&
            synced.template.endCardAudio &&
            Math.abs((prev.template.endCardAudio.duration || 0) - synced.template.endCardAudio.duration) >
              0.02
          ) {
            changed = true;
            nextTemplate = { ...nextTemplate, endCardAudio: synced.template.endCardAudio };
          }
          if (
            prev.template.midEngagementAudio?.dataUrl &&
            synced.template.midEngagementAudio &&
            Math.abs(
              (prev.template.midEngagementAudio.duration || 0) -
                synced.template.midEngagementAudio.duration
            ) > 0.02
          ) {
            changed = true;
            nextTemplate = {
              ...nextTemplate,
              midEngagementAudio: synced.template.midEngagementAudio,
            };
          }

          return changed
            ? { ...prev, slides: nextSlides, audio: nextAudio, template: nextTemplate }
            : prev;
        });
      });

    return () => {
      cancelled = true;
    };
  }, [isLoaded, project.id, project.slides, project.audio, project.template, setProject]);
}
