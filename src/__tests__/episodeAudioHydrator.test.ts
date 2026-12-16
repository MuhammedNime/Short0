import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countMissingVoiceoverSlides,
  hasSlideVoiceoverAudio,
  hydrateQuizProjectVoiceover,
} from '../series/episodeAudioHydrator';
import { QuestionSlide, createDefaultProject } from '../types/quiz';
import * as aiClient from '../services/aiClient';

vi.mock('../services/aiClient', async () => {
  const actual = await vi.importActual<typeof import('../services/aiClient')>('../services/aiClient');
  return {
    ...actual,
    generateSlideVoiceoverSafe: vi.fn(),
  };
});

describe('episodeAudioHydrator', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('detects missing and existing voiceover clips accurately', () => {
    const project = createDefaultProject();
    expect(hasSlideVoiceoverAudio(project.slides[0])).toBe(false);
    expect(countMissingVoiceoverSlides(project.slides)).toBe(project.slides.length);

    const withAudio: QuestionSlide = {
      ...project.slides[0],
      voiceover: {
        question: {
          fileName: 'q1.wav',
          dataUrl: 'data:audio/wav;base64,AAA',
          duration: 2.5,
        },
      },
    };
    expect(hasSlideVoiceoverAudio(withAudio)).toBe(true);
    expect(countMissingVoiceoverSlides([withAudio, ...project.slides.slice(1)])).toBe(
      project.slides.length - 1
    );
  });

  it('hydrates missing slide voiceovers without overwriting already-voiced slides', async () => {
    const base = createDefaultProject();
    const slide1: QuestionSlide = {
      ...base.slides[0],
      id: 's1',
      voiceover: {
        question: {
          fileName: 's1-q.wav',
          dataUrl: 'data:audio/wav;base64,EXISTING',
          duration: 2.0,
        },
      },
    };
    const slide2: QuestionSlide = {
      ...base.slides[0],
      id: 's2',
      slideType: 'storyScene',
      question: 'سر الحضارة المفقودة',
      spokenQuestion: 'في قلب الصحراء اكتشف العلماء مدينة مفقودة منذ آلاف السنين.',
      voiceover: undefined,
    };
    const project = {
      ...base,
      preferredAiVoice: 'Puck' as const,
      slides: [slide1, slide2],
    };

    const mockGen = vi.mocked(aiClient.generateSlideVoiceoverSafe);
    mockGen.mockImplementation(async (slide, _voice, mode) => ({
      slide: {
        ...slide,
        voiceover: {
          question: {
            fileName: `${slide.id}.wav`,
            dataUrl: `data:audio/wav;base64,NEW_${mode}`,
            duration: 3.1,
          },
        },
      },
    }));

    const result = await hydrateQuizProjectVoiceover(project, { persist: false });

    expect(mockGen).toHaveBeenCalledTimes(1);
    expect(mockGen).toHaveBeenCalledWith(
      slide2,
      'Puck',
      'questionOnly',
      expect.any(Function),
      undefined,
      'Modern Standard Arabic'
    );
    expect(result.generatedCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    expect(result.failedCount).toBe(0);
    expect(result.project.timing.autoSyncWithAudio).toBe(true);
    expect(result.project.slides[0].voiceover?.question?.dataUrl).toBe('data:audio/wav;base64,EXISTING');
    expect(result.project.slides[1].voiceover?.question?.dataUrl).toBe(
      'data:audio/wav;base64,NEW_questionOnly'
    );
  });
});
