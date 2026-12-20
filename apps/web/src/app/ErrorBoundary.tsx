import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * The last line before a blank page.
 *
 * A render error anywhere in the tree used to leave the student staring at
 * nothing: React unmounts the whole app and the browser shows white. This
 * catches it, says what happened in the two languages the site speaks, and
 * offers the one action that reliably helps — load the page again.
 *
 * It deliberately does not import the locale provider: if the provider itself
 * is what broke, the fallback still has to render. So the message is written
 * out in both languages, Arabic first.
 */

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    /* Nothing here talks to the network: a crash on a public page should not
       depend on the API being reachable to be recorded in the console. */
    console.error('SAHL: the page stopped rendering', error, info.componentStack);
  }

  private reload = () => {
    window.location.reload();
  };

  private home = () => {
    window.location.assign('/');
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="error-boundary" role="alert" dir="rtl">
        <div className="error-boundary__card">
          <p className="error-boundary__mark" aria-hidden="true">
            سهل
          </p>
          <h1 className="error-boundary__title">حصلت مشكلة في الصفحة</h1>
          <p className="error-boundary__body">
            حاجة وقعت وإحنا بنعرض الصفحة دي، ومش عايزينك تقعد قدام شاشة فاضية. جرّب تحمّل الصفحة
            تاني، ولو المشكلة فضلت ارجع للرئيسية وكلّمنا.
          </p>
          <p className="error-boundary__body" dir="ltr" lang="en">
            Something broke while this page was rendering. Reload it, and if it keeps
            happening go back to the home page and tell us.
          </p>
          <div className="error-boundary__actions">
            <button type="button" className="sahl-btn sahl-btn--primary" onClick={this.reload}>
              حمّل الصفحة تاني
            </button>
            <button type="button" className="sahl-btn sahl-btn--secondary" onClick={this.home}>
              الرئيسية
            </button>
          </div>
        </div>
      </div>
    );
  }
}
