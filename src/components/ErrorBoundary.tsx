import React from 'react';
import { clearProjectStore } from '../storage/projectStore';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  confirmWipe: boolean;
}

const TEMP_CACHE_KEYS = [
  'quizpro_studio_active_tab',
  'quizpro_apk_gemini_key_cooldowns_v1',
  'quizpro_apk_tts_daily_usage_v1',
  'quizpro_cloud_sync_meta_v1',
  'quizpro_ai_recent_questions_v1',
];

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', confirmWipe: false };
  }

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  private handleSoftResetAndReload = () => {
    try {
      for (const k of TEMP_CACHE_KEYS) {
        localStorage.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
    window.location.reload();
  };

  private handleFullWipeAndReload = async () => {
    await clearProjectStore();
    window.location.reload();
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-[#0c0c0c] text-[#f4ead2] p-6"
        >
          <div className="max-w-md w-full rounded-2xl bg-[#221c12] border border-[#5a4a2a] p-6 flex flex-col gap-4 text-center">
            <h1 className="text-lg font-bold text-[#EDD6A2]">
              حدث خلل أثناء تحميل الواجهة
            </h1>
            <p className="text-xs text-[#b8a684] leading-relaxed">
              يمكنك إعادة المحاولة أو تنظيف الكاش المؤقت مع الحفاظ على مشاريعك المحفوظة.
            </p>
            {this.state.message && (
              <p
                dir="ltr"
                className="text-[11px] font-mono bg-[#17130c] border border-[#5a4a2a] rounded-lg p-2.5 text-rose-300 break-words"
              >
                {this.state.message}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2.5 rounded-lg bg-[#17130c] border border-[#5a4a2a] hover:border-[#d4a73a] text-[#f4ead2] text-xs font-semibold cursor-pointer"
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={this.handleSoftResetAndReload}
                className="px-4 py-2.5 rounded-lg bg-[#00B050] hover:bg-[#00c85b] text-white text-xs font-bold cursor-pointer"
              >
                تنظيف الكاش المؤقت (آمن)
              </button>
            </div>
            <div className="pt-2 border-t border-[#5a4a2a]/50">
              {!this.state.confirmWipe ? (
                <button
                  type="button"
                  onClick={() => this.setState({ confirmWipe: true })}
                  className="text-[11px] text-rose-300/80 hover:text-rose-300 underline cursor-pointer"
                >
                  إعادة ضبط كاملة (مسح المشاريع المحلية)
                </button>
              ) : (
                <div className="flex flex-col gap-2 bg-rose-950/35 border border-rose-500/40 rounded-lg p-3">
                  <p className="text-[11px] text-rose-200 font-semibold">
                    سيتم حذف جميع المشاريع المحفوظة محلياً نهائياً. هل أنت متأكد؟
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => this.setState({ confirmWipe: false })}
                      className="px-3 py-1.5 rounded-md bg-[#17130c] border border-[#5a4a2a] text-[11px] text-[#f4ead2] cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={() => void this.handleFullWipeAndReload()}
                      className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                    >
                      تأكيد المسح الكامل
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
