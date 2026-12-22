/**
 * Agent Live error type — an HTTP status plus a machine-readable
 * code, shared by the service, credentials and function layers.
 */
export class AgentLiveError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}
