'use client'

// Shown while the recorded lecture being listened to is paused (lib/videoMode.ts).
// The line stays in the page while empty so a screen reader hears it arrive.
export function VideoPausedNote({ paused }: { paused: boolean }) {
  return (
    <div role="status" className={paused ? 'relative z-10 mt-4 px-4 sm:px-6 flex justify-center' : 'sr-only'}>
      {paused && (
        <p className="w-fit max-w-xl rounded-full px-4 py-2 text-[13px] leading-snug text-center dark:bg-white/[0.06] bg-white border dark:border-white/[0.1] border-black/[0.12] dark:text-white/85 text-gray-800">
          Paused with your video. Demist carries on by itself when it plays again.
        </p>
      )}
    </div>
  )
}
