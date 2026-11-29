export function LoadingScreen({ message = 'جارٍ تجهيز اللعبة...' }: { message?: string }) {
  return (
    <div className="yh-loading-screen" role="status" aria-live="polite">
      <div className="yh-loading-center">
        <span className="yh-loading-star" aria-hidden="true">✦</span>
        <span className="yh-loading-star yh-loading-star--pink" aria-hidden="true">✦</span>
        <span className="yh-loading-star yh-loading-star--green" aria-hidden="true">✦</span>
        <div className="yh-loading-logo">
          <img src="/brand/header-mascot.png" alt="يمكن هاي" width={140} height={72} />
        </div>
        <p className="yh-loading-caption">{message}</p>
      </div>
    </div>
  );
}
