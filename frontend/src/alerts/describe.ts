import type { AlertItem } from './context'

// The words for an alert, in one place so the side panel and the profile page always agree.
export function describeAlert(a: AlertItem): { title: string; text: string } {
  const original = a.original_dataset.name
  const version = a.new_dataset.name
  if (a.kind === 'original_revoked')
    return {
      title: `The original of “${version}” was revoked`,
      text: `The owner of “${original}”, the original your version is based on, has revoked it. Your own dataset is not affected.`,
    }
  if (a.kind === 'original_reinstated')
    return {
      title: `The original of “${version}” is active again`,
      text: `The owner of “${original}”, the original your version is based on, has brought it back. Your own dataset is not affected.`,
    }
  return {
    title: `New version of “${original}”`,
    text: `“${version}” by ${a.new_dataset.owner_name} was registered as a new version of your dataset. ${a.overlap_percent}% of the rows are the same${a.shared_rows ? ` (${a.shared_rows} rows)` : ''}.`,
  }
}
