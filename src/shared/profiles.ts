/** A profile is a name that becomes a folder: only letters, digits, dash and underscore, so it can never leave `profiles/`. */
export const PROFILE_NAME = /^[a-z0-9_-]{1,32}$/

export const cleanProfileName = (raw: string): string | null => {
  const name = raw.trim().toLowerCase()
  return PROFILE_NAME.test(name) ? name : null
}

/** The profile named by `--profile=name` on the command line, if valid. */
export const profileFromArgs = (argv: readonly string[]): string | null => {
  const arg = argv.find((a) => a.startsWith('--profile='))
  return arg ? cleanProfileName(arg.slice('--profile='.length)) : null
}
