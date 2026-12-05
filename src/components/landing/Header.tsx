// The landing's header, built like the app's: the mascot and wordmark on the left, the actions on the right.
// "Open Napkin" is the one blue action.
import { Mascot } from '@/components/brand/Mascot'
import { Button } from '@/components/ui/button'
import { GithubMark } from './GithubMark'

export const GITHUB_URL = 'https://github.com/mikaelendale/napkin'

export function Header({ appUrl }: { appUrl: string }) {
  return (
    <header className="flex items-center justify-between gap-4 px-5 py-4 md:px-6">
      <a href="/" className="flex items-center gap-1.5 rounded-[6px] outline-none focus-visible:ring-2 focus-visible:ring-blue" aria-label="Napkin">
        <Mascot size={36} />
        <img src="/brand/napkin-wordmark.svg" alt="" className="h-[21px] w-auto" />
      </a>
      <div className="flex items-center gap-2">
        <GithubLink />
        <Button asChild>
          <a href={appUrl}>Open Napkin</a>
        </Button>
      </div>
    </header>
  )
}

export function GithubLink({ className }: { className?: string }) {
  return (
    <Button variant="ghost" asChild className={className}>
      <a href={GITHUB_URL}>
        <GithubMark className="size-4" />
        <span className="max-sm:sr-only">GitHub</span>
      </a>
    </Button>
  )
}
