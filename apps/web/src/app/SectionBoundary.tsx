import { Component, type ErrorInfo, type ReactNode } from 'react';
import { isChunkError, reloadForNewBuild } from '../lib/chunkReload';

/**
 * A crash in one page should not cost the whole screen.
 *
 * The outer boundary in main.tsx stays as the last line, but a page that
 * throws now gets a compact card where the page would be, with the one action
 * that helps. When the cause is a chunk from an older build, the reload is
 * already on its way.
 */

type Props = { children: ReactNode; label?: string };
type State = { error: Error | null };

export class SectionBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('SAHL: this section stopped rendering', error, info.componentStack);
    if (isChunkError(error)) reloadForNewBuild();
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isChunkError(error);
    return (
      <div className="section-error" role="alert" dir="rtl">
        <p className="section-error__title">
          {stale ? 'الصفحة دي اتحمّلت من نسخة قديمة' : 'الحتة دي من الصفحة وقعت'}
        </p>
        <p className="section-error__body">
          {stale
            ? 'الموقع اتحدّث وإحنا فاتحينه. تحميل الصفحة تاني هيجيب النسخة الجديدة.'
            : 'باقي الموقع شغال. جرّب تحمّل الصفحة تاني، ولو المشكلة فضلت كلّمنا.'}
        </p>
        <p className="section-error__body" dir="ltr" lang="en">
          {stale
            ? 'The site was updated while this tab was open. Reloading brings the new version.'
            : 'The rest of the site still works. Reload, and tell us if it keeps happening.'}
        </p>
        <button type="button" className="sahl-btn sahl-btn--primary" onClick={() => window.location.reload()}>
          حمّل الصفحة تاني
        </button>
      </div>
    );
  }
}
