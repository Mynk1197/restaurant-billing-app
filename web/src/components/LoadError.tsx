import Banner from './Banner'

// Shown in place of a screen's content when loading it failed, so a dropped
// connection or a backend hiccup leaves a way forward instead of a spinner
// that never ends.
export default function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-3 py-4">
      <Banner tone="error">{message}</Banner>
      <button
        onClick={onRetry}
        className="self-center rounded-xl bg-orange-600 px-6 py-2.5 text-sm font-bold text-white"
      >
        Try again
      </button>
    </div>
  )
}
