import { describe, expect, it } from 'vitest';
import { parseFlexibleBulkImportText } from '../utils/flexibleBulkParser';
import { bankItemToQuestionSlide, BankQuestionItem } from '../storage/questionBankVault';

describe('flexibleBulkParser & rich slide snapshot preservation', () => {
  it('parses JSON arrays and objects with mixed slideTypes cleanly', () => {
    const json = JSON.stringify({
      slides: [
        {
          question: 'اللهم بارك لنا في رجب وشعبان',
          slideType: 'reminderKaraoke',
          options: ['حديث شريف', '', '', ''],
          sceneDurationSec: 8,
          reminderMood: 'goldenAmber',
        },
        {
          question: 'ما عاصمة الأردن؟',
          slideType: 'multiple3',
          options: ['إربد', 'عمّان', 'الزرقاء', ''],
          correctIndex: 1,
        },
      ],
    });
    const slides = parseFlexibleBulkImportText(json, {
      defaultCategory: 'general',
      formatOverride: 'auto',
    });
    expect(slides).toHaveLength(2);
    expect(slides[0].slideType).toBe('reminderKaraoke');
    expect(slides[0].sceneDurationSec).toBe(8);
    expect(slides[0].reminderMood).toBe('goldenAmber');
    expect(slides[1].slideType).toBe('multiple3');
    expect(slides[1].correctIndex).toBe(1);
  });

  it('parses pipe-delimited single lines with * or trailing answer index', () => {
    const raw = [
      'ما أطول سورة في القرآن؟ | البقرة* | آل عمران | النساء | المائدة | 286 آية',
      'هل الشمس نجم؟ | صح | خطأ | كوكب صغير',
      'أكثر الكواكب حرارة؟ | عطارد | الزهرة | المريخ | زحل | 2',
    ].join('\n');

    const slides = parseFlexibleBulkImportText(raw, {
      defaultCategory: 'islamic',
      formatOverride: 'auto',
    });
    expect(slides).toHaveLength(3);
    expect(slides[0].slideType).toBe('multiple');
    expect(slides[0].correctIndex).toBe(0);
    expect(slides[0].explanationText).toBe('286 آية');
    expect(slides[1].slideType).toBe('trueFalse');
    expect(slides[1].correctIndex).toBe(0);
    expect(slides[2].correctIndex).toBe(1);
  });

  it('splits consecutive numbered questions without blank lines and reads Arabic answer footer', () => {
    const raw = [
      '1- ما هو الكوكب الأحمر؟',
      'أ) الزهرة',
      'ب) المريخ',
      'ج) المشتري',
      'د) عطارد',
      'الإجابة: ب',
      '2- من أول من أسلم من الرجال؟',
      'أ) عمر بن الخطاب',
      '* أبو بكر الصديق',
      'ج) عثمان بن عفان',
      'د) علي بن أبي طالب',
    ].join('\n');

    const slides = parseFlexibleBulkImportText(raw, {
      defaultCategory: 'general',
      formatOverride: 'auto',
    });
    expect(slides).toHaveLength(2);
    expect(slides[0].question).toBe('ما هو الكوكب الأحمر؟');
    expect(slides[0].options[1]).toBe('المريخ');
    expect(slides[0].correctIndex).toBe(1);
    expect(slides[1].question).toBe('من أول من أسلم من الرجال؟');
    expect(slides[1].options[1]).toBe('أبو بكر الصديق');
    expect(slides[1].correctIndex).toBe(1);
  });

  it('supports single-line reminders, quotes, and stickman scene action tags', () => {
    const reminderSlides = parseFlexibleBulkImportText(
      'سبحان الله وبحمده\nلا إله إلا الله\nالحمد لله',
      { defaultCategory: 'islamic', formatOverride: 'reminderKaraoke', splitMode: 'lines' }
    );
    expect(reminderSlides).toHaveLength(3);
    expect(reminderSlides.every((s) => s.slideType === 'reminderKaraoke')).toBe(true);

    const storySlides = parseFlexibleBulkImportText(
      '[مندهش] حقيقة لا يعرفها الكثيرون\nالسطر التوضيحي\n\n[يحتفل] النتيجة النهائية المذهلة',
      { defaultCategory: 'general', formatOverride: 'stickmanScene' }
    );
    expect(storySlides).toHaveLength(2);
    expect(storySlides[0].sceneAction).toBe('shock');
    expect(storySlides[0].question).toBe('حقيقة لا يعرفها الكثيرون');
    expect(storySlides[1].sceneAction).toBe('celebrate');
  });

  it('restores rich slideSnapshot fields faithfully when converting bank items back to slides', () => {
    const bankItem: BankQuestionItem = {
      id: 'bank-test-1',
      category: 'islamic',
      slideType: 'stickmanScene',
      badgeText: 'مشهد 1',
      question: 'قصة قصيرة ملهمة',
      options: ['نقطة 1', 'نقطة 2', '', ''],
      correctIndex: 0,
      topicTag: 'قصصي',
      usedInVideo: false,
      createdAt: Date.now(),
      normalizedKey: 'قصة قصيرة ملهمة',
      slideSnapshot: {
        sceneDurationSec: 9.5,
        sceneAction: 'pray',
        sceneActorStyle: 'stickman',
        sceneCameraMotion: 'zoomIn',
        speakerNames: ['أحمد', 'سالم'],
        slideBgDataUrl: 'data:image/png;base64,AAA',
      },
    };

    const restored = bankItemToQuestionSlide(bankItem);
    expect(restored.slideType).toBe('stickmanScene');
    expect(restored.sceneDurationSec).toBe(9.5);
    expect(restored.sceneAction).toBe('pray');
    expect(restored.sceneCameraMotion).toBe('zoomIn');
    expect(restored.speakerNames).toEqual(['أحمد', 'سالم']);
    expect(restored.slideBgDataUrl).toBe('data:image/png;base64,AAA');
  });
});
