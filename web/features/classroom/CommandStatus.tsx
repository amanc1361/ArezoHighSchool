export function CommandStatus({
  error,
  uncertain,
  busy,
  onRetry,
}: {
  error: string;
  uncertain: boolean;
  busy: boolean;
  onRetry: () => void;
}) {
  return (
    <>
      {error && (
        <p className="learning-error" role="alert">
          {error}
        </p>
      )}
      {uncertain && (
        <div className="learning-hint">
          <p>نتیجهٔ ثبت هنوز تأیید نشده است. همان درخواست را پیگیری کنید.</p>
          <button disabled={busy} type="button" onClick={onRetry}>
            پیگیری نتیجهٔ ثبت
          </button>
        </div>
      )}
    </>
  );
}
